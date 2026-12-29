import Foundation
import UIKit
import UniformTypeIdentifiers
import WizardChatCore

struct MessageMention: Hashable {
    let label: String
    let userId: String
    let isOwn: Bool
}

struct ChatEntry: Identifiable {
    struct SystemSpan {
        let text: String
        let userId: String?
    }

    struct SystemSubject {
        let userId: String
        let name: String
        let avatarUrl: String?
        let spans: [SystemSpan]
    }

    struct MemberRunSummary {
        let text: String
        let users: [MemberRef]
    }

    enum Kind {
        case message(body: String, isEmote: Bool, isNotice: Bool)
        case image(MediaContent)
        case sticker(MediaContent)
        case video(MediaContent)
        case audio(MediaContent, isVoice: Bool, waveform: [Float])
        case file(MediaContent)
        case location(body: String, geoUri: String, description: String?)
        case poll(PollContent)
        case gallery(caption: String?, items: [ChatEntry])
        case redacted
        case undecryptable(String)
        case system(String, isProfileChange: Bool = false, isState: Bool = false, subject: SystemSubject? = nil)
        case call(CallHistoryView)
        case dateDivider(Date)
    }

    var isForwardable: Bool {
        switch kind {
        case .message, .image, .sticker, .video, .audio, .file, .location, .gallery: true
        default: false
        }
    }

    var editableMedia: MediaContent? {
        switch kind {
        case .image(let media), .video(let media), .file(let media): return media
        case .audio(let media, let isVoice, _): return isVoice ? nil : media
        default: return nil
        }
    }

    var editableText: String? { markedText ?? plainText }

    private var plainText: String? {
        if case .message(let body, _, _) = kind { return body }
        guard let media = editableMedia else { return nil }
        guard let caption = media.caption, !caption.trimmingCharacters(in: .whitespaces).isEmpty,
              caption != media.filename else { return "" }
        return caption
    }

    var attachment: MediaContent? {
        switch kind {
        case .image(let media), .video(let media), .file(let media): media
        case .audio(let media, _, _): media
        default: nil
        }
    }

    var copyableText: String? {
        if case .message(let body, _, _) = kind { return body.isEmpty ? nil : body }
        if case .gallery(let caption, _) = kind { return caption }
        guard let caption = plainText, !caption.isEmpty else { return nil }
        return caption
    }

    enum ContentType: Hashable {
        case text, notice, emote, image, video, audio, file, location
    }

    struct MediaContent {
        let source: MediaSource
        let body: String
        let caption: String?
        let shownCaption: String?
        let filename: String
        let mimetype: String?
        let width: CGFloat?
        let height: CGFloat?
        let size: Int?
        let duration: TimeInterval?
        let thumbnail: MediaSource?
        let blurhash: String?
        let isAnimated: Bool
        let gif: GifFavourite?

        init(_ media: MediaInfo, body: String? = nil, caption: String? = nil) {
            source = media.source
            shownCaption = media.captionMasked ?? caption ?? media.caption
            self.body = body ?? media.captionMasked ?? media.caption ?? media.filename
            self.caption = caption ?? media.caption
            filename = media.filename
            mimetype = media.mimetype
            width = media.width.map { CGFloat($0) }
            height = media.height.map { CGFloat($0) }
            size = media.size
            duration = media.durationMs.map { TimeInterval($0) / 1000 }
            thumbnail = media.thumbnailSource
            blurhash = media.blurhash
            isAnimated = media.isAnimated || media.mimetype == "image/gif"
            gif = media.gif
        }
    }

    struct PollContent {
        struct Answer: Identifiable {
            let id: String
            let text: String
            let votes: Int
            let votedByMe: Bool
        }
        let question: String
        let answers: [Answer]
        let maxSelections: Int
        let isDisclosed: Bool
        let hasEnded: Bool
        let totalVotes: Int
    }

    struct ReactionGroup: Identifiable {
        var id: String { key }
        let key: String
        let count: Int
        let reactedByMe: Bool
        let senders: [String]
    }

    struct ReplyQuote {
        enum MediaKind { case image, sticker, video, audio, voice, file }

        let eventId: String
        let senderName: String
        let text: String
        var sender = ""
        var emotes: [String: String] = [:]
        var media: MediaContent?
        var mediaKind: MediaKind?
        var spoiler = false
        var undecryptable = false
    }

    let id: String
    let kind: Kind
    let sender: String
    let senderName: String
    let senderAvatarUrl: String?
    let isOwn: Bool
    let timestamp: Date
    let isSending: Bool
    let isEdited: Bool
    var itemKey: String?
    var eventId: String?
    var contentType: ContentType?
    var reactions: [ReactionGroup] = []
    var readBy: [String] = []
    var readAt: [String: Date] = [:]
    var sendFailed = false
    var upload: Int?
    var showsUpload: Bool { upload != nil || galleryItems.contains { $0.upload != nil } }
    var replyTo: ReplyQuote?
    var isForwarded = false
    var isEditable = false
    var allowsActions: Bool {
        switch kind {
        case .redacted, .undecryptable: false
        default: true
        }
    }
    var canBeRepliedTo: Bool { eventId != nil && allowsActions }
    var isGrouped = false
    /// The account's own name when the message shows a per-message profile's (MSC4144)
    var personaAccountName: String?
    var personaId: String?
    var colorId: String { personaId ?? sender }
    /// The text with its spoilers masked, when it has some
    var masked: String?
    /// Markdown with `||` around its spoilers, to edit
    var markedText: String?
    var mentions: [MessageMention] = []
    var rich: [RichBlock]?
    var mediaSpoiler: String?
    var galleryItems: [ChatEntry] = []
    var thread: ThreadSummaryView?
    var threadRoot: String?
    var threadTitle: String?
    var linkPreviews: [UrlPreview]?
    var memberGroup: String?
    var memberSummary: MemberRunSummary?

    var summary: String {
        switch kind {
        case .message(let body, _, _): return masked ?? body
        case .image(let media): return media.shownCaption ?? String(localized: "media.image")
        case .sticker(let media): return media.body
        case .video: return String(localized: "media.video")
        case .audio(_, let isVoice, _): return isVoice ? String(localized: "composer.voice.record") : String(localized: "timeline.audioFile")
        case .file(let media): return media.filename
        case .location: return String(localized: "timeline.locationShared")
        case .poll(let poll): return poll.question
        case .gallery(let caption, _): return masked ?? caption ?? String(localized: "media.image")
        default: return ""
        }
    }

    var replySummary: String {
        switch kind {
        case .image(let media): return Self.mediaLabel("image", caption: media.shownCaption)
        case .video(let media): return Self.mediaLabel("video", caption: media.shownCaption)
        case .audio(let media, let isVoice, _): return isVoice ? Self.mediaLabel("voice") : media.shownCaption ?? media.filename
        case .file(let media): return media.shownCaption ?? media.filename
        case .sticker: return Self.mediaLabel("sticker")
        case .location: return Self.mediaLabel("location")
        case .poll(let poll): return L10n.format("media.poll", poll.question)
        case .gallery(let caption, _): return Self.mediaLabel("image", caption: masked ?? caption)
        default: return summary
        }
    }

    static func mediaLabel(_ type: String, caption: String? = nil) -> String {
        caption ?? L10n.format("media.\(type)")
    }

    /// Adds read receipts (yours aren't shown), newest first
    mutating func addReceipts(_ receipts: [ReadReceiptView], ownUserId: String) {
        var readAt: [String: Date] = [:]
        let others = receipts.filter { $0.userId != ownUserId }
        for receipt in others {
            if let ts = receipt.timestamp { readAt[receipt.userId] = Date(timeIntervalSince1970: TimeInterval(ts) / 1000) }
        }
        mergeReceipts(readBy: others.map(\.userId), readAt: readAt)
    }

    mutating func mergeReceipts(readBy users: [String], readAt dates: [String: Date]) {
        readAt.merge(dates) { a, b in max(a, b) }
        readBy = Array(Set(readBy + users))
            .sorted { (readAt[$0] ?? .distantPast) > (readAt[$1] ?? .distantPast) }
    }

    func shows(_ eventId: String) -> Bool {
        self.eventId == eventId || galleryItems.contains { $0.eventId == eventId }
    }

    var isContent: Bool {
        switch kind {
        case .system, .call, .dateDivider: return false
        default: return true
        }
    }
}

@MainActor
final class TimelineModel: ObservableObject {
    @Published private(set) var entries: [ChatEntry] = []
    @Published private(set) var isPaginating = false
    @Published private(set) var reachedStart = false
    @Published private(set) var hasLoaded = false
    @Published private(set) var typingNames: [String] = []
    @Published private(set) var typingIds: [String] = []
    @Published var sendError: String?
    @Published var loadFailed = false
    @Published private(set) var unreadStart: UnreadStart?
    @Published private(set) var pinnedIds: Set<String> = []
    @Published private(set) var isLive = true
    @Published private(set) var openAt: String?
    @Published var showsMediaViewer = false

    let client: WizardClient
    let roomId: String
    private let kind: TimelineKind
    private let onlyTypes: Set<ChatEntry.ContentType>?
    private var timeline: RoomTimeline?
    private var items: [TimelineEntry] = []
    private var converted: [ChatEntry?] = []
    private var subscriptions: [Subscription] = []
    private var requestedReplies: Set<String> = []
    private var isTyping = false
    private var ownUserId: String { client.userId ?? "" }


    init(client: WizardClient, roomId: String, threadRoot: String? = nil, pinnedOnly: Bool = false,
         onlyTypes: Set<ChatEntry.ContentType>? = nil, opensAtUnread: Bool = false) {
        self.client = client
        self.roomId = roomId
        self.kind = threadRoot.map { .thread(.init(rootEventId: $0)) }
            ?? (pinnedOnly ? .pinned : opensAtUnread ? .unread : .main)
        self.onlyTypes = onlyTypes
    }

    private var started = false

    deinit {
        subscriptions.forEach { $0.cancel() }
    }

    func start() async {
        await AppServices.notifier.catchUp(client, roomId: roomId)
        guard !started else { return }
        started = true
        Task { await loadPinned() }
        do {
            let timeline = kind == .main
                ? try await client.timeline(roomId: roomId)
                : try await client.timelineOf(roomId: roomId, kind: kind)
            self.timeline = timeline
            try? await timeline.setDisplay(display: display)
            if kind == .unread {
                unreadStart = try? await timeline.unreadStart()
                if AppServices.notifier.opensAtMention(roomId) { try? await timeline.goLive() }
                subscriptions.append(timeline.watchShown { [weak self] update in
                    MainActor.assumeIsolated {
                        guard let self else { return }
                        if update.live != self.isLive {
                            self.isLive = update.live
                            self.reachedStart = false
                        }
                        if let openAt = update.openAt { self.openAt = openAt }
                        self.apply(update.diffs)
                    }
                })
            } else {
                subscriptions.append(timeline.watch { [weak self] diffs in
                    MainActor.assumeIsolated { self?.apply(diffs) }
                })
            }
            if kind == .main || kind == .unread {
                subscriptions.append(timeline.watchTyping { [weak self] users in
                    MainActor.assumeIsolated {
                        self?.typingNames = users.map { $0.displayName ?? Self.localpart($0.userId) }
                        self?.typingIds = users.map(\.userId)
                    }
                })
            }
        } catch {
            started = false
            sendError = readableError(error)
        }
    }

    func goLive() async {
        try? await timeline?.goLive()
        for _ in 0..<40 where !isLive {
            try? await Task.sleep(for: .milliseconds(50))
        }
    }

    func showUnread() async -> ChatEntry? {
        guard let eventId = try? await timeline?.showUnread() else { return nil }
        for _ in 0..<40 {
            if let entry = entry(eventId: eventId) { return entry }
            try? await Task.sleep(for: .milliseconds(50))
        }
        return nil
    }

    func entry(eventId: String) -> ChatEntry? {
        entries.first { $0.shows(eventId) }
    }

    func paginateForwards() async -> Bool {
        guard !isLive, let timeline else { return true }
        return (try? await timeline.paginateForward(events: 30)) ?? false
    }

    func loadPinned() async {
        pinnedIds = Set((try? await client.roomDetails(roomId: roomId))?.pinnedEventIds ?? [])
    }

    func togglePin(_ entry: ChatEntry) async {
        guard let timeline, let eventId = entry.eventId else { return }
        if pinnedIds.contains(eventId) {
            await report { try await timeline.unpin(eventId: eventId) }
            pinnedIds.remove(eventId)
        } else {
            await report { try await timeline.pin(eventId: eventId) }
            pinnedIds.insert(eventId)
        }
    }

    func reportMessage(_ entry: ChatEntry, reason: String?) async -> Bool {
        guard let eventId = entry.eventId else { return false }
        do {
            try await client.reportEvent(roomId: roomId, eventId: eventId, reason: reason)
            return true
        } catch {
            sendError = readableError(error)
            return false
        }
    }

    func source(of entry: ChatEntry) async -> String? {
        guard let eventId = entry.eventId,
              let source = try? await client.eventSource(roomId: roomId, eventId: eventId) else { return nil }
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        guard let data = try? encoder.encode(source.decrypted ?? source.original) else { return nil }
        return String(decoding: data, as: UTF8.self)
    }

    func retry(_ entry: ChatEntry) async {
        guard let timeline, let itemKey = entry.itemKey else { return }
        await report { try await timeline.retrySend(itemKey: itemKey) }
    }

    func retrySending() {
        for entry in entries where entry.sendFailed {
            Task { await retry(entry) }
        }
    }

    func show(eventId: String) async -> Bool {
        if await loadUntil(eventId: eventId) { return true }
        guard (try? await timeline?.showEvent(eventId: eventId)) == true else { return false }
        for _ in 0..<40 {
            if entry(eventId: eventId) != nil { return true }
            try? await Task.sleep(for: .milliseconds(50))
        }
        return false
    }

    func isOutsideThread(eventId: String) async -> Bool {
        guard entry(eventId: eventId) == nil else { return false }
        return (try? await timeline?.showEvent(eventId: eventId)) == false
    }

    private func loadUntil(eventId: String, maxPages: Int = 3) async -> Bool {
        for _ in 0..<maxPages {
            if entries.contains(where: { $0.eventId == eventId || $0.galleryItems.contains { $0.eventId == eventId } }) {
                return true
            }
            guard !reachedStart else { return false }
            await paginateBackwards()
            try? await Task.sleep(for: .milliseconds(50))
        }
        return entries.contains { $0.eventId == eventId }
    }

    func paginateBackwards() async {
        guard let timeline, !isPaginating, !reachedStart else { return }
        isPaginating = true
        defer { isPaginating = false }
        let result: Bool? = await withTaskGroup(of: Bool?.self) { group in
            group.addTask { try? await timeline.paginateBack(events: 30) }
            group.addTask { try? await Task.sleep(for: .seconds(25)); return nil }
            let first = await group.next() ?? nil
            group.cancelAll()
            return first
        }
        if let result {
            reachedStart = result
            loadFailed = false
        } else if !Task.isCancelled {
            loadFailed = true
        }
    }

    func send(_ text: String, html: String? = nil, emote: Bool = false, replyTo: String? = nil, mentions: Mentions? = nil,
              linkPreview: LinkPreviewChoice? = nil) async {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let timeline, !trimmed.isEmpty else { return }
        await report {
            try await timeline.sendMessage(kind: emote ? .emote : .text, body: trimmed, html: html, replyTo: replyTo, mentions: mentions,
                                           linkPreview: linkPreview)
        }
    }

    func sendNotice(_ text: String, replyTo: String? = nil) async {
        guard let timeline else { return }
        await report { try await timeline.sendMessage(kind: .notice, body: text, replyTo: replyTo) }
    }

    func edit(_ entry: ChatEntry, newText: String, html: String? = nil, mentions: Mentions? = nil) async {
        guard let timeline, let itemKey = entry.itemKey else { return }
        if entry.editableMedia != nil {
            await report { try await timeline.editCaption(itemKey: itemKey, caption: newText, html: html, mentions: mentions) }
        } else {
            await report { try await timeline.editText(itemKey: itemKey, body: newText, html: html, mentions: mentions) }
        }
    }

    func redact(_ entry: ChatEntry) async {
        guard let timeline, let itemKey = entry.itemKey else { return }
        await report { try await timeline.redact(itemKey: itemKey) }
    }

    func toggleReaction(_ key: String, on entry: ChatEntry) async {
        guard let timeline else { return }
        if entry.galleryItems.count >= 2, case .image = entry.kind {
            let itemKeys = entry.galleryItems.compactMap(\.itemKey)
            await report { try await timeline.toggleGroupReaction(itemKeys: itemKeys, key: key) }
        } else if let itemKey = entry.itemKey {
            await report { try await timeline.toggleReaction(itemKey: itemKey, key: key) }
        }
    }

    func sendFile(at url: URL, caption: String? = nil, replyTo: String? = nil, spoiler: Bool = false) async {
        await sendFiles([url], caption: caption, replyTo: replyTo, spoiler: spoiler)
    }

    /// The caption and reply go with the first file
    func sendFiles(_ urls: [URL], caption: String? = nil, captionHtml: String? = nil, mentions: Mentions? = nil,
                   replyTo: String? = nil, spoiler: Bool = false) async {
        for (index, url) in urls.enumerated() {
            let first = index == 0
            await send(url, caption: first ? caption : nil, captionHtml: first ? captionHtml : nil,
                       mentions: first ? mentions : nil, replyTo: first ? replyTo : nil, spoiler: spoiler)
        }
    }

    /// The caption and reply go with the first gallery
    func sendGalleries(_ urls: [URL], caption: String?, captionHtml: String?, mentions: Mentions?, replyTo: String?) async {
        guard let timeline else { return }
        for (index, urls) in Self.splitIntoGalleries(urls).enumerated() {
            let options = index == 0
                ? GalleryOptions(caption: caption, captionHtml: captionHtml, mentions: mentions, replyTo: replyTo)
                : GalleryOptions()
            await report {
                var files: [GalleryFile] = []
                for url in urls {
                    let (data, options) = try await Self.attachment(at: url)
                    files.append(GalleryFile(bytes: data, options: options))
                }
                try await timeline.sendGallery(files: files, options: options)
            }
        }
    }

    /// A gallery is in memory as a whole while it is handed over, so big ones are split too
    private static func splitIntoGalleries(_ urls: [URL]) -> [[URL]] {
        let bytes = urls.reduce(0) { $0 + ((try? $1.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0) }
        let wanted = max((urls.count + 9) / 10, (bytes + 199_999_999) / 200_000_000)
        let count = max(min(wanted, urls.count / 2), 1)
        return (0..<count).map { Array(urls[($0 * urls.count / count)..<(($0 + 1) * urls.count / count)]) }
    }

    private func send(_ url: URL, caption: String?, captionHtml: String? = nil, mentions: Mentions? = nil,
                      replyTo: String?, spoiler: Bool) async {
        guard let timeline else { return }
        await report {
            var (data, options) = try await Self.attachment(at: url)
            options.caption = caption
            options.captionHtml = captionHtml
            options.mentions = mentions
            options.replyTo = replyTo
            options.spoiler = spoiler ? true : nil
            try await timeline.sendFile(bytes: data, options: options)
        }
    }

    private static func attachment(at url: URL) async throws -> (Data, AttachmentOptions) {
        let type = UTType(filenameExtension: url.pathExtension) ?? .data
        var mimetype = type.preferredMIMEType ?? "application/octet-stream"
        var filename = url.lastPathComponent
        var image: Data?
        if type.conforms(to: .image), let data = try? Data(contentsOf: url), let shareable = MediaMetadata.shareableImage(data) {
            image = shareable.data
            mimetype = shareable.mimetype
            filename = url.deletingPathExtension().lastPathComponent + "." + shareable.ext
        }
        var options = AttachmentOptions(filename: filename, mimetype: mimetype, isAnimated: mimetype == "image/gif")
        if let image {
            if let size = MediaMetadata.imageSize(of: image) {
                options.width = Int(size.width)
                options.height = Int(size.height)
            }
            let thumb = mimetype == "image/gif" ? nil : MediaMetadata.imageThumbnail(of: image)
            if let thumb {
                options.thumbnail = AttachmentThumbnail(data: thumb.data, mimetype: "image/jpeg",
                                                        width: thumb.width, height: thumb.height)
            }
            options.blurhash = await MediaMetadata.blurhash(of: thumb?.data ?? image)
        } else if type.conforms(to: .movie) {
            let video = await MediaMetadata.video(at: url)
            options.width = video.size.map { Int($0.width) }
            options.height = video.size.map { Int($0.height) }
            options.durationMs = video.duration.map { Int($0 * 1000) }
            if let frame = await MediaMetadata.videoFrame(at: url) {
                options.thumbnail = AttachmentThumbnail(data: frame.data, mimetype: "image/jpeg",
                                                        width: frame.width, height: frame.height)
                options.blurhash = await MediaMetadata.blurhash(of: frame.data)
            }
        } else if type.conforms(to: .audio) {
            options.durationMs = await MediaMetadata.duration(at: url).map { Int($0 * 1000) }
        }
        return (try image ?? Data(contentsOf: url), options)
    }

    func sendVoiceMessage(at url: URL, duration: TimeInterval, waveform: [Float], replyTo: String?) async {
        guard let timeline else { return }
        let options = AttachmentOptions(
            filename: url.lastPathComponent,
            mimetype: "audio/mp4",
            voice: true,
            durationMs: Int(duration * 1000),
            waveform: waveform.map { Int(($0 * 1024).rounded()) },
            replyTo: replyTo
        )
        await report {
            let data = try Data(contentsOf: url)
            try await timeline.sendFile(bytes: data, options: options)
        }
    }

    func sendSticker(url: String, body: String, info: JSONValue, replyTo: String?) async {
        await sendSticker(source: ["url": .string(url)], body: body, info: info, replyTo: replyTo)
    }

    /// Encrypted rooms get an encrypted upload (a `file` source), others a plain `url`
    func sendGif(_ gif: GifFavourite, replyTo: String?) async -> Bool {
        guard let timeline, let url = URL(string: gif.url) else { return false }
        do {
            if url.scheme == "mxc" {
                try await timeline.sendGifFavourite(gif: gif, replyTo: replyTo)
                return true
            }
            let (data, _) = try await URLSession.shared.data(from: url)
            var options = AttachmentOptions(filename: "GIF.gif", mimetype: "image/gif", replyTo: replyTo, isAnimated: true)
            options.width = gif.width
            options.height = gif.height
            options.gifSource = gif.url
            options.blurhash = await MediaMetadata.blurhash(of: data)
            try await timeline.sendFile(bytes: data, options: options)
            return true
        } catch {
            return false
        }
    }

    private func sendSticker(source: [String: JSONValue], body: String, info: JSONValue, replyTo: String?) async {
        guard let timeline else { return }
        var content: [String: JSONValue] = ["body": .string(body), "info": info]
        content.merge(source) { _, new in new }
        if let replyTo {
            content["m.relates_to"] = .object(["m.in_reply_to": .object(["event_id": .string(replyTo)])])
        }
        await report { try await timeline.sendEvent(eventType: "m.sticker", content: .object(content)) }
    }

    func createPoll(question: String, answers: [String], disclosed: Bool) async {
        guard let timeline else { return }
        await report {
            try await timeline.sendPoll(question: question, answers: answers, maxSelections: 1, undisclosed: !disclosed)
        }
    }

    func vote(_ answerId: String, in entry: ChatEntry) async {
        guard let timeline, let eventId = entry.eventId else { return }
        await report { try await timeline.vote(pollEventId: eventId, answers: [answerId]) }
    }

    func endPoll(_ entry: ChatEntry) async {
        guard let timeline, let eventId = entry.eventId else { return }
        await report { try await timeline.endPoll(pollEventId: eventId) }
    }

    func sendLocation(latitude: Double, longitude: Double, description: String?, replyTo: String?) async {
        guard let timeline else { return }
        let geoUri = "geo:\(latitude),\(longitude)"
        let body = description.map { "\($0) (\(geoUri))" } ?? geoUri
        await report { try await timeline.sendLocation(body: body, geoUri: geoUri, description: description) }
    }

    private func report(_ work: () async throws -> Void) async {
        do {
            try await work()
        } catch {
            sendError = readableError(error)
        }
    }

    /// Public receipts when "Send read receipts" is on, private ones otherwise
    func markAsRead(sendReceipts: Bool) async {
        try? await timeline?.markAsRead(_private: !sendReceipts)
    }

    func setTyping(_ typing: Bool) {
        guard typing != isTyping, let timeline else { return }
        isTyping = typing
        Task { try? await timeline.setTyping(typing: typing) }
    }

    func members() async -> [Member] {
        ((try? await client.members(roomId: roomId)) ?? []).filter { !$0.isInvite }
    }

    private func apply(_ diffs: [ListDiff<TimelineEntry>]) {
        for diff in diffs {
            diff.apply(to: &items)
            converted.apply(diff.map { [ownUserId] in Self.makeEntry($0, ownUserId: ownUserId) })
        }
        loadMissingReplies()
        if items.contains(where: { if case .timelineStart = $0 { return true }; return false }) {
            reachedStart = true
        }
        rebuild()
        if !hasLoaded { hasLoaded = true }
    }

    private func rebuild() {
        // Receipts on events that aren't shown move to the message above them
        var entries: [ChatEntry] = []
        for (item, entry) in zip(items, converted) {
            if let entry {
                entries.append(entry)
            } else if case .event(let event) = item, !event.readBy.isEmpty,
                      let last = entries.lastIndex(where: \.isContent) {
                entries[last].addReceipts(event.readBy, ownUserId: ownUserId)
            }
        }
        if let onlyTypes {
            entries = entries.filter { entry in
                switch entry.kind {
                case .dateDivider: return true
                case .gallery(_, let items): return items.contains { $0.contentType.map(onlyTypes.contains) == true }
                default: return entry.contentType.map(onlyTypes.contains) == true
                }
            }
            entries = entries.enumerated().filter { index, entry in
                guard case .dateDivider = entry.kind else { return true }
                guard index + 1 < entries.count else { return false }
                if case .dateDivider = entries[index + 1].kind { return false }
                return true
            }.map(\.element)
        }
        self.entries = entries
    }

    var groupImages = UserDefaults.standard.object(forKey: "groupImages") as? Bool ?? true {
        didSet { if groupImages != oldValue { updateDisplay() } }
    }

    var showJoinLeave = UserDefaults.standard.object(forKey: "showJoinLeave") as? Bool ?? true {
        didSet { if showJoinLeave != oldValue { updateDisplay() } }
    }

    var showProfileChanges = UserDefaults.standard.object(forKey: "showProfileChanges") as? Bool ?? false {
        didSet { if showProfileChanges != oldValue { updateDisplay() } }
    }

    var showStateEvents = UserDefaults.standard.bool(forKey: "developerMode") {
        didSet { if showStateEvents != oldValue { updateDisplay() } }
    }

    private var display: TimelineDisplay {
        TimelineDisplay(groupImages: groupImages && onlyTypes == nil, showJoinLeave: showJoinLeave,
                        showProfileChanges: showProfileChanges, showStateEvents: showStateEvents)
    }

    private func updateDisplay() {
        guard let timeline else { return }
        let display = display
        Task { try? await timeline.setDisplay(display: display) }
    }

    private func loadMissingReplies() {
        guard let timeline else { return }
        for case .event(let event) in items {
            guard case .unavailable? = event.inReplyTo, let id = event.eventId,
                  requestedReplies.insert(id).inserted else { continue }
            Task { try? await timeline.loadReplyDetails(eventId: id) }
        }
    }

    private static func makeEntry(_ item: TimelineEntry, ownUserId: String) -> ChatEntry? {
        let event: TimelineEntry.Event
        switch item {
        case .dateDivider(let divider):
            let date = date(divider.timestamp)
            return ChatEntry(id: divider.id, kind: .dateDivider(date), sender: "", senderName: "",
                             senderAvatarUrl: nil, isOwn: false, timestamp: date, isSending: false, isEdited: false)
        case .readMarker, .timelineStart:
            return nil
        case .event(let value):
            event = value
        }

        let kind: ChatEntry.Kind
        var contentType: ChatEntry.ContentType?
        var masked: String?
        var markedText: String?
        var mentions: [MessageMention] = []
        var rich: [RichBlock]?
        var mediaSpoiler: String?
        switch event.content {
        case .text(let text):
            rich = text.rich
            let mentioned = Self.mentionText(text.html, ownUserId: ownUserId)
            kind = .message(body: mentioned?.text ?? text.body, isEmote: false, isNotice: false)
            contentType = .text
            masked = text.masked
            markedText = text.editable
            mentions = mentioned?.mentions ?? []
        case .notice(let notice):
            rich = notice.rich
            let mentioned = Self.mentionText(notice.html, ownUserId: ownUserId)
            kind = .message(body: mentioned?.text ?? notice.body, isEmote: false, isNotice: true)
            contentType = .notice
            masked = notice.masked
            markedText = notice.editable
            mentions = mentioned?.mentions ?? []
        case .emote(let emote):
            let mentioned = Self.mentionText(emote.html, ownUserId: ownUserId)
            kind = .message(body: mentioned?.text ?? emote.body, isEmote: true, isNotice: false)
            contentType = .emote
            masked = emote.masked
            markedText = emote.editable
            rich = emote.rich
            mentions = mentioned?.mentions ?? []
        case .image(let image):
            let mentioned = Self.mentionText(image.media.captionHtml, ownUserId: ownUserId)
            masked = image.media.captionMasked
            markedText = image.media.captionEditable
            rich = image.media.captionRich
            kind = .image(.init(image.media, caption: masked == nil ? mentioned?.text : nil))
            mentions = mentioned?.mentions ?? []
            contentType = .image
            mediaSpoiler = image.media.spoiler ? image.media.spoilerReason ?? "" : nil
        case .video(let video):
            let mentioned = Self.mentionText(video.media.captionHtml, ownUserId: ownUserId)
            masked = video.media.captionMasked
            markedText = video.media.captionEditable
            rich = video.media.captionRich
            kind = .video(.init(video.media, caption: masked == nil ? mentioned?.text : nil))
            mentions = mentioned?.mentions ?? []
            contentType = .video
            mediaSpoiler = video.media.spoiler ? video.media.spoilerReason ?? "" : nil
        case .audio(let audio):
            let waveform = (audio.media.waveform ?? []).map { Float($0) / 1024 }
            kind = .audio(.init(audio.media), isVoice: audio.media.voice, waveform: waveform)
            contentType = .audio
        case .file(let file):
            let mentioned = Self.mentionText(file.media.captionHtml, ownUserId: ownUserId)
            masked = file.media.captionMasked
            markedText = file.media.captionEditable
            rich = file.media.captionRich
            kind = .file(.init(file.media, caption: masked == nil ? mentioned?.text : nil))
            mentions = mentioned?.mentions ?? []
            contentType = .file
        case .sticker(let sticker):
            kind = .sticker(.init(sticker.media, body: sticker.body))
        case .location(let location):
            kind = .location(body: location.body, geoUri: location.geoUri, description: location.description)
            contentType = .location
        case .poll(let value):
            let poll = value.poll
            kind = .poll(ChatEntry.PollContent(
                question: poll.question,
                answers: poll.answers.map { .init(id: $0.id, text: $0.text, votes: $0.votes, votedByMe: poll.myVotes.contains($0.id)) },
                maxSelections: poll.maxSelections,
                isDisclosed: !poll.undisclosed,
                hasEnded: poll.ended,
                totalVotes: poll.totalVotes
            ))
        case .gallery(let gallery):
            let mentioned = Self.mentionText(gallery.html, ownUserId: ownUserId)
            let caption = mentioned?.text ?? gallery.body
            kind = .gallery(caption: caption.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : caption,
                            items: Self.galleryItems(gallery.items, of: event))
            mentions = mentioned?.mentions ?? []
            rich = gallery.rich
            masked = gallery.masked
        case .redacted:
            kind = .redacted
        case .unableToDecrypt(let utd):
            kind = .undecryptable(Self.decryptionMessage(utd.reason))
        case .membership(let membership):
            guard let spans = describe(membership, sender: event.senderName ?? event.sender, senderId: event.sender) else { return nil }
            let avatar = membership.avatarUrl ?? (event.sender == membership.userId ? event.senderAvatar : nil)
            let subject = ChatEntry.SystemSubject(userId: membership.userId, name: membership.displayName ?? membership.userId, avatarUrl: avatar, spans: spans)
            kind = .system(spans.map(\.text).joined(), subject: subject)
        case .profileChange(let change):
            let name = change.displayName ?? event.senderName ?? change.userId
            guard let spans = describe(change, name: name) else { return nil }
            let avatar = change.avatarUrl ?? (event.sender == change.userId && !change.avatarChanged ? event.senderAvatar : nil)
            let subject = ChatEntry.SystemSubject(userId: change.userId, name: name, avatarUrl: avatar, spans: spans)
            kind = .system(spans.map(\.text).joined(), isProfileChange: true, subject: subject)
        case .state(let state):
            let type = state.stateKey.isEmpty ? state.eventType : "\(state.eventType) \(state.stateKey)"
            let name = event.senderName ?? event.sender
            let spans = Self.linked("timeline.stateEventChanged", ["name": event.sender], name, type)
            let subject = ChatEntry.SystemSubject(userId: event.sender, name: name, avatarUrl: event.senderAvatar, spans: spans)
            kind = .system(spans.map(\.text).joined(), isState: true, subject: subject)
        case .call(let call):
            kind = .call(call.call)
        default:
            return nil
        }

        var entry = ChatEntry(
            id: event.id,
            kind: kind,
            sender: event.sender,
            senderName: displayName(event),
            senderAvatarUrl: avatarUrl(event),
            isOwn: event.isOwn,
            timestamp: date(event.timestamp),
            isSending: event.sendState == .sending,
            isEdited: event.edited
        )
        applyPersona(event, to: &entry)
        entry.itemKey = event.itemKey
        entry.eventId = event.eventId
        entry.contentType = contentType
        entry.sendFailed = event.sendState == .failed
        entry.upload = event.upload
        entry.masked = masked
        entry.markedText = markedText
        entry.mentions = mentions
        entry.rich = rich
        entry.mediaSpoiler = mediaSpoiler
        entry.isEditable = event.isEditable
        entry.thread = event.thread
        entry.threadRoot = event.threadRoot
        entry.threadTitle = event.threadTitle
        entry.replyTo = event.inReplyTo.map(Self.quote)
        entry.isForwarded = event.forwarded
        entry.isGrouped = event.grouped
        entry.linkPreviews = event.linkPreviews
        entry.memberGroup = event.memberGroup
        entry.memberSummary = event.memberSummary.map(Self.memberRunSummary)
        entry.reactions = Self.reactionGroups(event.group?.reactions ?? event.reactions)
        entry.addReceipts(event.group?.readBy ?? event.readBy, ownUserId: ownUserId)
        if let group = event.group {
            entry.galleryItems = group.images.map { Self.groupedImage($0, of: event, ownUserId: ownUserId) }
        }
        return entry
    }

    private static func memberRunSummary(_ summary: MemberSummary) -> ChatEntry.MemberRunSummary {
        var seen = Set<String>()
        let users = summary.parts.flatMap(\.users).filter { seen.insert($0.userId).inserted }
        let text = summary.parts.map { part in
            L10n.format("timeline.memberSummary.part", memberNames(part.users), memberChanges(part.changes, many: part.users.count > 1))
        }.joined(separator: ", ")
        return .init(text: text, users: users)
    }

    private static func memberNames(_ users: [MemberRef]) -> String {
        let names = users.map { $0.name ?? $0.userId }
        switch names.count {
        case 0: return ""
        case 1: return names[0]
        case 2: return L10n.format("timeline.memberSummary.pair", names[0], names[1])
        default: return L10n.format("timeline.memberSummary.others", names[0], names.count - 1)
        }
    }

    private static func memberChanges(_ changes: [MemberChange], many: Bool) -> String {
        let group = many ? "many" : "one"
        let phrases = changes.map { L10n.format("timeline.memberSummary.\(group).\($0.kind.rawValue)", $0.count) }
        guard let last = phrases.last else { return "" }
        guard phrases.count > 1 else { return last }
        return L10n.format("timeline.memberSummary.pair", phrases.dropLast().joined(separator: ", "), last)
    }

    private static func reactionGroups(_ reactions: [Reaction]) -> [ChatEntry.ReactionGroup] {
        reactions.map { .init(key: $0.key, count: $0.count, reactedByMe: $0.mine, senders: $0.senders) }
    }

    private static func groupedImage(_ image: GroupedImage, of event: TimelineEntry.Event, ownUserId: String) -> ChatEntry {
        var entry = ChatEntry(id: image.id, kind: .image(.init(image.media, caption: nil)), sender: event.sender,
                              senderName: displayName(event), senderAvatarUrl: avatarUrl(event),
                              isOwn: event.isOwn, timestamp: date(image.timestamp),
                              isSending: image.sendState == .sending, isEdited: image.edited)
        entry.itemKey = image.itemKey
        entry.eventId = image.eventId
        entry.contentType = .image
        entry.sendFailed = image.sendState == .failed
        entry.upload = image.upload
        entry.isEditable = image.isEditable
        entry.mediaSpoiler = image.media.spoiler ? image.media.spoilerReason ?? "" : nil
        entry.reactions = reactionGroups(image.reactions)
        entry.addReceipts(image.readBy, ownUserId: ownUserId)
        applyPersona(event, to: &entry)
        return entry
    }

    private static func date(_ timestamp: Int) -> Date {
        Date(timeIntervalSince1970: TimeInterval(timestamp) / 1000)
    }

    static func localpart(_ userId: String) -> String {
        String(userId.dropFirst().prefix { $0 != ":" })
    }

    private static let mentionLink = try? NSRegularExpression(
        pattern: #"<a\s[^>]*href=["']https://matrix\.to/#/((?:@|%40)[^"'?]+)[^"']*["'][^>]*>(.*?)</a>"#,
        options: [.caseInsensitive, .dotMatchesLineSeparators])

    /// The body has only names, so mentions (matrix.to links in the HTML, as Element sends them)
    /// are read from the HTML and shown as "@name" pills
    static func mentionText(_ html: String?, ownUserId: String?) -> (text: String, mentions: [MessageMention])? {
        guard let html, let mentionLink else { return nil }
        var text = html.replacingOccurrences(of: "(?s)<mx-reply>.*?</mx-reply>", with: "",
                                             options: [.regularExpression, .caseInsensitive])
        let matches = mentionLink.matches(in: text, range: NSRange(location: 0, length: (text as NSString).length))
        guard !matches.isEmpty else { return nil }
        var mentions: [MessageMention] = []
        for match in matches.reversed() {
            let ns = text as NSString
            let userId = ns.substring(with: match.range(at: 1)).removingPercentEncoding ?? ns.substring(with: match.range(at: 1))
            let name = decodeEntities(ns.substring(with: match.range(at: 2))
                .replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression))
                .trimmingCharacters(in: .whitespaces)
            let bare = name.isEmpty || name.hasPrefix("http") || name.hasPrefix("matrix:")
            let label = bare ? userId : name.hasPrefix("@") ? name : "@" + name
            mentions.insert(MessageMention(label: label, userId: userId, isOwn: userId == ownUserId), at: 0)
            let escaped = label.replacingOccurrences(of: "&", with: "&amp;")
                .replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;")
            text = ns.replacingCharacters(in: match.range, with: escaped)
        }
        text = text
            .replacingOccurrences(of: "<br\\s*/?>", with: "\n", options: [.regularExpression, .caseInsensitive])
            .replacingOccurrences(of: "</(p|div|li|h[1-6]|blockquote|pre|tr)>", with: "\n", options: [.regularExpression, .caseInsensitive])
            .replacingOccurrences(of: "<li[^>]*>", with: "• ", options: [.regularExpression, .caseInsensitive])
            .replacingOccurrences(of: #"<img[^>]*alt="([^"]*)"[^>]*>"#, with: "$1", options: [.regularExpression, .caseInsensitive])
            .replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
            .replacingOccurrences(of: "&nbsp;", with: " ")
            .replacingOccurrences(of: "\n{3,}", with: "\n\n", options: .regularExpression)
        return (decodeEntities(text).trimmingCharacters(in: .whitespacesAndNewlines), mentions)
    }

    private static func decodeEntities(_ text: String) -> String {
        text.replacingOccurrences(of: "&lt;", with: "<").replacingOccurrences(of: "&gt;", with: ">")
            .replacingOccurrences(of: "&quot;", with: "\"").replacingOccurrences(of: "&#39;", with: "'")
            .replacingOccurrences(of: "&amp;", with: "&")
    }

    private static func galleryItems(_ items: [GalleryItem], of event: TimelineEntry.Event) -> [ChatEntry] {
        // One ring for the whole gallery: on its grid, or on the only picture or the first file without one
        let images = items.indices.filter { items[$0].kind == .image }
        let showsUpload = images.count > 1 ? nil : images.first ?? items.indices.first
        return items.enumerated().map { index, item in
            let media = ChatEntry.MediaContent(item.media)
            let (kind, contentType): (ChatEntry.Kind, ChatEntry.ContentType) = switch item.kind {
            case .image: (.image(media), .image)
            case .video: (.video(media), .video)
            case .audio: (.audio(media, isVoice: item.media.voice, waveform: (item.media.waveform ?? []).map { Float($0) / 1024 }), .audio)
            case .file: (.file(media), .file)
            }
            var entry = ChatEntry(id: "\(event.id)#\(index)", kind: kind, sender: event.sender,
                                  senderName: displayName(event), senderAvatarUrl: avatarUrl(event),
                                  isOwn: event.isOwn, timestamp: date(event.timestamp),
                                  isSending: event.sendState == .sending, isEdited: event.edited)
            applyPersona(event, to: &entry)
            entry.itemKey = event.itemKey
            entry.eventId = event.eventId
            entry.contentType = contentType
            entry.mediaSpoiler = item.media.spoiler ? item.media.spoilerReason ?? "" : nil
            if index == showsUpload { entry.upload = event.upload }
            return entry
        }
    }

    private static func displayName(_ event: TimelineEntry.Event) -> String {
        event.persona?.displayName ?? event.senderName ?? event.sender
    }

    private static func avatarUrl(_ event: TimelineEntry.Event) -> String? {
        event.persona.avatar(or: event.senderAvatar)
    }

    private static func applyPersona(_ event: TimelineEntry.Event, to entry: inout ChatEntry) {
        guard let persona = event.persona else { return }
        if persona.displayName != nil {
            entry.personaAccountName = event.senderName ?? event.sender
            entry.personaId = persona.id
        }
    }

    private static func quote(_ reply: ReplyPreview) -> ChatEntry.ReplyQuote {
        switch reply {
        case .ready(let ready):
            let rich: [RichBlock]? = switch ready.content {
            case .text(let text): text.rich
            case .notice(let notice): notice.rich
            case .emote(let emote): emote.rich
            default: nil
            }
            var quote = ChatEntry.ReplyQuote(eventId: ready.eventId,
                                             senderName: ready.persona?.displayName ?? ready.senderName ?? ready.sender,
                                             text: quoteText(ready.content) ?? ready.summary, sender: ready.sender,
                                             emotes: rich?.emoticons ?? [:])
            switch ready.content {
            case .image(let image):
                quote.media = .init(image.media); quote.mediaKind = .image; quote.spoiler = image.media.spoiler
            case .sticker(let sticker):
                quote.media = .init(sticker.media, body: sticker.body); quote.mediaKind = .sticker
            case .video(let video):
                quote.media = .init(video.media); quote.mediaKind = .video; quote.spoiler = video.media.spoiler
            case .audio(let audio):
                quote.media = .init(audio.media); quote.mediaKind = audio.media.voice ? .voice : .audio
            case .file(let file):
                quote.media = .init(file.media); quote.mediaKind = .file
            case .unableToDecrypt:
                quote.undecryptable = true
            default:
                break
            }
            return quote
        case .unavailable(let reply):
            return .init(eventId: reply.eventId, senderName: "", text: "")
        case .pending(let reply):
            return .init(eventId: reply.eventId, senderName: "", text: "")
        }
    }

    private static func quoteText(_ content: EntryContent) -> String? {
        switch content {
        case .image(let image): ChatEntry.mediaLabel("image", caption: image.media.captionMasked ?? image.media.caption)
        case .video(let video): ChatEntry.mediaLabel("video", caption: video.media.captionMasked ?? video.media.caption)
        case .audio(let audio) where audio.media.voice: ChatEntry.mediaLabel("voice")
                case .sticker: ChatEntry.mediaLabel("sticker")
        case .location: ChatEntry.mediaLabel("location")
        case .poll(let poll): L10n.format("media.poll", poll.poll.question)
        case .gallery(let gallery): ChatEntry.mediaLabel("image", caption: gallery.masked ?? (gallery.body.isEmpty ? nil : gallery.body))
        default: nil
        }
    }

    private static func decryptionMessage(_ reason: UtdReason) -> String {
        switch reason {
        case "sentBeforeWeJoined": return String(localized: "timeline.decryptBeforeJoined")
        case "malformed": return String(localized: "timeline.decryptMalformed")
        case "verificationViolation": return String(localized: "timeline.decryptSenderIdentityReset")
        case "unsignedDevice", "unknownDevice": return String(localized: "timeline.decryptUnverifiedSender")
        case "withheldForUnverifiedOrInsecureDevice", "withheldBySender": return String(localized: "timeline.decryptWithheld")
        case "historicalMessageAndDeviceIsUnverified": return String(localized: "timeline.decryptUnverifiedSession")
        default: return String(localized: "timeline.couldNotDecrypt")
        }
    }

    private static func describe(_ change: EntryContent.ProfileChange, name: String) -> [ChatEntry.SystemSpan]? {
        let subject = ["name": change.userId]
        if change.nameChanged, let newName = change.newName, let oldName = change.oldName {
            return linked("timeline.userChangedName", subject, oldName, newName)
        }
        if change.nameChanged, let newName = change.newName { return linked("timeline.userSetName", subject, change.userId, newName) }
        if change.nameChanged { return linked("timeline.userRemovedName", subject, change.oldName ?? change.userId) }
        if change.avatarChanged { return linked("timeline.userChangedAvatar", subject, name) }
        return nil
    }

    private static func describe(_ membership: EntryContent.Membership, sender: String, senderId: String) -> [ChatEntry.SystemSpan]? {
        let name = membership.displayName ?? membership.userId
        let subject = ["name": membership.userId]
        // The core passes the SDK's change names through
        switch membership.change {
        case "Joined", "InvitationAccepted": return linked("timeline.userJoined", subject, name)
        case "Left": return linked("timeline.userLeft", subject, name)
        case "KickedAndBanned": return linked("timeline.userBanned", subject, name)
        case "Kicked": return linked("timeline.userKicked", ["user": membership.userId, "kicker": senderId], name, sender)
        default: return nil
        }
    }

    private static func linked(_ key: String, _ users: [String: String], _ args: CVarArg...) -> [ChatEntry.SystemSpan] {
        let raw = String(format: NSLocalizedString(key, comment: ""), locale: .current, arguments: args)
        var spans: [ChatEntry.SystemSpan] = []
        var last = raw.startIndex
        for match in raw.matches(of: /<(name|user|kicker)>(.*?)<\/\1>/) {
            if last < match.range.lowerBound { spans.append(.init(text: String(raw[last..<match.range.lowerBound]), userId: nil)) }
            spans.append(.init(text: String(match.output.2), userId: users[String(match.output.1)]))
            last = match.range.upperBound
        }
        if last < raw.endIndex { spans.append(.init(text: String(raw[last...]), userId: nil)) }
        return spans
    }
}

func readableError(_ error: Error) -> String {
    let message = error.localizedDescription
    if error is URLError || message.localizedCaseInsensitiveContains("error sending request")
        || message.localizedCaseInsensitiveContains("timed out") {
        return String(localized: "common.connectionFailed")
    }
    return message.isEmpty ? String(localized: "common.somethingWentWrong") : message
}

extension [RichBlock] {
    var emoticons: [String: String] {
        var found: [String: String] = [:]
        func visit(_ spans: [RichSpan]) {
            for span in spans { if let url = span.emoticon, found[span.text] == nil { found[span.text] = url } }
        }
        for block in self {
            switch block {
            case .paragraph(let paragraph): visit(paragraph.spans)
            case .heading(let heading): visit(heading.spans)
            case .quote(let quote): found.merge(quote.blocks.emoticons) { first, _ in first }
            case .itemList(let list): for item in list.items { found.merge(item.emoticons) { first, _ in first } }
            case .code, .rule: break
            }
        }
        return found
    }
}

extension Optional where Wrapped == PersonaView {
    func avatar(or account: String?) -> String? {
        guard let persona = self else { return account }
        return persona.clearsAvatar ? nil : persona.avatarUrl ?? account
    }

    func colorId(or sender: String) -> String {
        self?.displayName == nil ? sender : self?.id ?? sender
    }
}

import WizardChatCore
import SwiftUI
import CoreImage.CIFilterBuiltins
import UIKit.UIGestureRecognizerSubclass

struct RoomView: View {
    let room: RoomSummary
    let threadRoot: String?
    @StateObject private var timeline: TimelineModel
    @EnvironmentObject private var prefs: AppPreferences
    @EnvironmentObject private var notifier: MessageNotifier
    @Environment(\.theme) private var theme

    init(room: RoomSummary, client: WizardClient, threadRoot: String? = nil) {
        self.room = room
        self.threadRoot = threadRoot
        _timeline = StateObject(wrappedValue: TimelineModel(
            client: client, roomId: room.id, threadRoot: threadRoot, opensAtUnread: threadRoot == nil
        ))
    }

    @State private var openThread: IdentifiedString?
    @State private var threadUnreads: [String: ThreadUnread] = [:]
    @State private var showThreads = false

    @State private var backAnchorVisible = false
    @State private var isAtBottom = true
    @State private var farFromBottom = false
    @State private var newWhileAway = 0
    @State private var userScrolledAway = false
    @State private var opening = true
    @State private var loadingNewer = false
    @State private var isUserScrolling = false
    @State private var dragStartGap: CGFloat?
    @State private var keyboardMoving = false
    @State private var fillsScreen = true
    @State private var loadingOlder = false
    /// Set once the chat has been scrolled to the newest message after opening. Until then
    /// the top placeholder can look "visible" during the first layout and must not load history.
    @State private var positioned = false
    @State private var stickToBottomForKeyboard = false
    @State private var composerTop: CGFloat = .infinity
    @State private var pickerLift = PickerLift()
    /// Space under the newest message. The list runs under the composer and the keyboard down to
    /// the bottom of the window, so it's the distance from the composer's top to there.
    private var visualBottomMargin: CGFloat {
        guard composerTop.isFinite, composerTop > 0 else { return 0 }
        return max(Self.windowHeight - composerTop, 0)
    }

    private static var windowHeight: CGFloat {
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        return scene?.keyWindow?.bounds.height ?? scene?.screen.bounds.height ?? 0
    }

    /// Space above the oldest message: the list starts at the top of the window, so it's
    /// where the navigation bar ends.
    @State private var visualTopMargin: CGFloat = 0
    @State private var replyTo: ChatEntry?
    @State private var editing: ChatEntry?
    @State private var reactingTo: ChatEntry?
    @State private var reactionDetails: IdentifiedString?
    @State private var addAfterReactionDetails: ChatEntry?
    @State private var menuTarget: MessageMenuTarget?
    @State private var afterMenu: (() -> Void)?
    @StateObject private var reactionPacks = PacksStore()
    @State private var showSettings = false
    @State private var showMedia = false
    @State private var barWidth: CGFloat = 0
    @State private var canPin = false
    @State private var canRedactOthers = false
    @State private var canSendMessage = true
    @State private var canReact = true
    @State private var canRedactOwn = true
    @State private var replacementRoom: String?
    @State private var predecessorRoom: String?
    @State private var openedPredecessor: RoomSummary?
    @State private var reporting: ChatEntry?
    @State private var deleting: ChatEntry?
    @State private var reportReason = ""
    @State private var sourceText: IdentifiedString?
    @State private var forwarding: ForwardTarget?
    @State private var editHistory: EditHistory?
    @State private var selectingText: IdentifiedString?
    @State private var linkPreviews: LinkPreviewLoader?
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.roomOpener) private var roomOpener
    @Environment(\.railRoom) private var railRoom
    @Environment(\.roomHidden) private var roomHidden
    @Environment(\.roomPreview) private var roomPreview
    @EnvironmentObject private var calls: CallManager
    @State private var profileUserId: String?
    @State private var highlightedId: String?
    @State private var unreadEventId: String?
    @State private var unreadSeen = false
    @State private var settled = false
    @State private var lineOnScreen = false
    @State private var callBarHeight: CGFloat = 0
    @State private var jumping = false
    @State private var place = ReadingPlace()
    @State private var floatingDate = FloatingDate()
    @State private var placeLost = false
    @State private var lastReadId: String?
    @Environment(\.scenePhase) private var scenePhase
    @State private var threadJump: String?
    @Environment(\.dismiss) private var dismiss
    @State private var expandedMemberGroups: Set<String> = []
    @State private var audioPlaybacks = AudioPlaybacks()

    private static let bottomId = "timeline-bottom"

    private func loadThreadUnreads() async {
        guard threadRoot == nil,
              let unreads = try? await timeline.client.threadUnreads(roomId: room.id) else { return }
        threadUnreads = Dictionary(unreads.map { ($0.rootEventId, $0) }, uniquingKeysWith: { a, _ in a })
    }

    private func markThreadRead(_ root: String) {
        Task {
            let thread = try? await timeline.client.timelineOf(roomId: room.id, kind: .thread(.init(rootEventId: root)))
            try? await thread?.markAsRead(_private: !prefs.sendReadReceipts)
            await loadThreadUnreads()
        }
    }

    private var threadSignature: [String] {
        timeline.entries.compactMap { entry in
            entry.thread.map { "\(entry.id)|\($0.replies)|\($0.latestEventId ?? "")" }
        } + ["\(room.unreadMessages)|\(room.unreadMentions)|\(room.unreadThreads)|\(room.lastActivity ?? 0)", openThread?.id ?? "", "\(showThreads)"]
    }

    var body: some View {
        GeometryReader { _ in
            ScrollViewReader { proxy in
                timelineScroll(proxy)
                    .environment(\.mediaViewerActions, viewerActions)
                    .environment(\.mediaTimeline, timeline)
                    .audioPlaybacks(audioPlaybacks)
                    .onReceive(timeline.$entries) { audioPlaybacks.stopDeleted(in: $0) }
                    .onReceive(timeline.$entries) { returnToPlace(in: $0, proxy) }
                    // Flipped (newest first, at the visual bottom), so history and images
                    // loading in above can't move what you're reading. Safe areas are flipped
                    // too, so they're applied by hand: the composer at the visual bottom, the
                    // navigation bar at the visual top.
                    // Measured on screen (the keyboard moves the composer, not the list).
                    // The list ignores them inside the flip, and gets the whole window outside it:
                    // SwiftUI mirrors the keyboard's area around the list, so in the space left by a
                    // tall composer it would land in the wrong place and add a gap.
                    .modifier(PickerLiftMargin(lift: pickerLift, margin: visualBottomMargin))
                    .contentMargins(.bottom, visualTopMargin + 8, for: .scrollContent)
                    .contentMargins(.bottom, visualTopMargin, for: .scrollIndicators)
                    .hidingScrollEdgeEffects()
                    .ignoresSafeArea(edges: .vertical)
                    .flippedVertically()
                    .overlay(alignment: .top) {
                        BlurredBar()
                            .frame(height: visualTopMargin)
                            .allowsHitTesting(false)
                    }
                    .fillingWindow()
                    .opacity(positioned && opening ? 0 : 1)

                    .overlay(alignment: .top) { unreadBar(proxy) }
                    .overlay(alignment: .bottomTrailing) {
                        if !isAtBottom && (!timeline.isLive || (userScrolledAway && (farFromBottom || newWhileAway > 0))) {
                            JumpToNewestButton(newCount: newWhileAway) {
                                newWhileAway = 0
                                userScrolledAway = false
                                place.eventId = nil
                                placeLost = false
                                Task { await timeline.goLive() }
                                withAnimation(.easeOut(duration: WZ.MotionDuration.slow)) { scrollToNewest(proxy) }
                            }
                            .padding(.trailing, WZ.Space.space5)
                            .padding(.bottom, WZ.Space.space4)
                            .transition(.scale(scale: 0.6).combined(with: .opacity))
                        }
                    }
                    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in
                        keyboardMoving = true
                        stickToBottomForKeyboard = isAtBottom || !userScrolledAway
                    }
                    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
                        keyboardMoving = true
                    }
                    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidHideNotification)) { _ in
                        keyboardMoving = false
                    }
                    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidShowNotification)) { _ in
                        keyboardMoving = false
                        guard stickToBottomForKeyboard else { return }
                        withAnimation(.easeOut(duration: WZ.MotionDuration.normal)) { scrollToNewest(proxy) }
                    }
                    .onChange(of: notifier.eventToFocus?.eventId, initial: true) { _, _ in
                        guard threadRoot == nil, let focus = notifier.eventToFocus, focus.roomId == room.id else { return }
                        notifier.eventToFocus = nil
                        jumping = true
                        Task {
                            await jump(to: focus.eventId, proxy)
                            jumping = false
                            if isAtBottom, !timeline.isLive { loadNewer() }
                        }
                    }
                    .onChange(of: threadJump) { _, eventId in
                        guard let eventId else { return }
                        threadJump = nil
                        Task {
                            if await timeline.isOutsideThread(eventId: eventId) {
                                dismiss()
                                notifier.eventToFocus = (room.id, eventId)
                            } else {
                                await jump(to: eventId, proxy)
                            }
                        }
                    }
                    .onChange(of: timeline.entries.isEmpty, initial: true) { _, isEmpty in
                        guard !isEmpty, !positioned else { return }
                        positioned = true
                        Task {
                            await openAtFirstUnread(proxy)
                            railRoom?.ready()
                        }
                    }
                    .onChange(of: timeline.entries.last?.id) { previousId, lastId in
                        guard lastId != nil, positioned else { return }
                        if !timeline.isLive {
                            if let previousId { proxy.scrollTo(visibleId(previousId), anchor: .top) }
                            return
                        }
                        // Unless you scrolled up to read, follow new messages (the list can keep
                        // the previous one in place, leaving the new one just below). Your own
                        // always brings you back down.
                        if !userScrolledAway || timeline.entries.last?.isOwn == true {
                            newWhileAway = 0
                            withAnimation(.easeOut(duration: WZ.MotionDuration.normal)) { scrollToNewest(proxy) }
                        } else {
                            newWhileAway += 1
                        }
                    }
                    .onChange(of: roomHidden) { _, hidden in
                        guard threadRoot == nil else { return }
                        if hidden {
                            if notifier.activeRoomId == room.id { notifier.activeRoomId = nil }
                            return
                        }
                        notifier.activeRoomId = room.id
                        notifier.clear(roomId: room.id)
                    }
            }
        }
        .onGeometryChange(for: CGFloat.self) { max($0.frame(in: .global).minY, 0) } action: { visualTopMargin = $0 }
        .safeAreaInset(edge: .bottom, spacing: WZ.Space.space0) {
            VStack(spacing: WZ.Space.space2) {
                if threadRoot != nil, timeline.reachedStart, timeline.entries.filter(\.isContent).count <= 1 {
                    Text(String(localized: "timeline.threadEmpty"))
                        .font(.wizard(WZ.FontSize.sm))
                        .foregroundStyle(theme.textMuted)
                        .frame(maxWidth: .infinity)
                }
                if threadRoot == nil, calls.isInCall {
                    CallBar {
                        if let callRoom = calls.room, callRoom.isVoice { roomOpener.open(callRoom.id, false) } else { calls.showCallScreen = true }
                    }
                    .padding(.horizontal, WZ.Space.space4)
                }
                IdentityWarning(roomId: room.id, client: timeline.client, encrypted: room.isEncrypted)
                if session.connectionLost {
                    OfflineStatus()
                } else if prefs.typingIndicators && !timeline.typingNames.isEmpty {
                    TypingIndicator(names: timeline.typingNames, ids: timeline.typingIds, roomId: room.id)
                }
                if let replacementRoom {
                    TombstoneBar(roomId: room.id, replacementRoom: replacementRoom, client: timeline.client)
                } else if !canSendMessage {
                    ComposerBlocked()
                } else {
                    ComposerView(timeline: timeline, room: room, replyTo: $replyTo, editing: $editing, threadRoot: threadRoot) { typing in
                        if prefs.typingIndicators { timeline.setTyping(typing) }
                    }
                    .environment(pickerLift)
                }
            }
            .onGeometryChange(for: CGFloat.self) { $0.frame(in: .global).minY } action: { composerTop = $0 }
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { barWidth = $0 }
        .background(ChatBackgroundView().ignoresSafeArea())
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackgroundVisibility(.hidden, for: .navigationBar)
        .toolbar {
            if threadRoot == nil, let showList = railRoom?.showList {
                ToolbarItem(placement: .topBarLeading) {
                    Button(action: showList) { Image("ph-caret-left-bold").foregroundStyle(theme.textPrimary) }
                        .accessibilityLabel(String(localized: "common.back"))
                }
            }
            ToolbarItem(placement: .topBarLeading) {
                if threadRoot != nil {
                    ThreadTitle(room: room, title: timeline.entries.first { $0.threadTitle != nil }?.threadTitle)
                        .fixedSize()
                        .padding(.trailing, WZ.Space.space2)
                        .padding(.leading, -WZ.Space.space2)
                        .frame(minHeight: WZ.Size.touchTarget)
                } else {
                    Button { showSettings = true } label: {
                        RoomTitle(room: room, maxWidth: RoomTitle.maxWidth(barWidth: barWidth, buttons: 2) + WZ.Space.space2,
                                  avatarSize: WZ.SizeControl.md)
                            .fixedSize()
                            .padding(.leading, prefs.showRoomAvatars || room.isDirect ? WZ.Space.space2 : WZ.Space.space6)
                            .padding(.trailing, WZ.Space.space6)
                            .padding(.vertical, WZ.Space.space2)
                            .frame(minHeight: WZ.Size.touchTarget)
                            .floatingGlass(in: Capsule())
                            .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint(String(localized: "timeline.showsRoomSettingsMembers"))
                }
            }
            .glassBackgroundHidden()
            if threadRoot == nil {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button { showThreads = true } label: {
                        IconWithDot(unread: UnreadState(unread: !threadUnreads.isEmpty, mentions: threadUnreads.values.reduce(0) { $0 + Int($1.mentions) })) {
                            Image("ph-chat-dots-regular").foregroundStyle(theme.textPrimary)
                        }
                    }
                        .accessibilityLabel(String(localized: "timeline.threads"))
                    Menu {
                        Button { startCall(video: false) } label: {
                            Label(menu: String(localized: "timeline.voiceCall"), icon: "ph-phone-regular")
                        }
                        Button { startCall(video: true) } label: {
                            Label(menu: String(localized: "timeline.videoCall"), icon: "ph-video-camera-regular")
                        }
                    } label: {
                        Label(String(localized: "call.startCall"), image: "ph-phone-regular").labelStyle(.iconOnly)
                    }
                    .disabled(room.inCall || calls.isInCall(roomId: room.id))
                    .accessibilityLabel(String(localized: "call.startCall"))
                }
            }
        }
        .environment(\.threadUnreads, threadUnreads)
        .task(id: threadSignature) {
            await loadThreadUnreads()
        }
        .navigationDestination(item: $openThread) { root in
            RoomView(room: room, client: timeline.client, threadRoot: root.id)
        }
        .navigationDestination(item: $openedPredecessor) { old in
            RoomView(room: old, client: timeline.client).id(old.id)
        }
        .sheet(isPresented: $showThreads) {
            ThreadListView(room: room, client: timeline.client, unreads: threadUnreads, onMarkRead: markThreadRead) { root in
                showThreads = false
                openThread = IdentifiedString(id: root)
            }
        }
        .overlay(alignment: .top) {
            if threadRoot == nil, !calls.isInCall(roomId: room.id),
               room.inCallElsewhere || room.callParticipants.contains(where: { $0 != session.userId }) {
                JoinCallBar(room: room).padding(.top, WZ.Space.space3)
                    .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { callBarHeight = $0 }
                    .onDisappear { callBarHeight = 0 }
            }
        }
        .sheet(isPresented: $showSettings, onDismiss: { Task { await timeline.loadPinned() } }) {
            RoomSettingsView(room: room, client: timeline.client, onJump: { eventId in
                showSettings = false
                notifier.eventToFocus = (room.id, eventId)
            }, onMediaReply: canSendMessage ? mediaReply : nil)
        }
        .sheet(isPresented: $showMedia) {
            NavigationStack {
                RoomMediaView(room: room, client: timeline.client, onReply: canSendMessage ? mediaReply : nil,
                              onShowInChat: threadRoot == nil ? mediaShowInChat : nil)
                    .toolbar {
                        ToolbarItem(placement: .confirmationAction) { Button(String(localized: "common.done")) { showMedia = false } }
                    }
            }
        }
        .sheet(item: $sourceText) { source in SourceView(json: source.id) }
        .sheet(item: $forwarding) { forwarding in ForwardSheet(fromRoomId: room.id, eventId: forwarding.id, preview: forwarding.preview) }
        .sheet(item: $editHistory) { history in EditHistoryView(versions: history.versions) }
        .sheet(item: $selectingText) { text in SelectTextView(text: text.id) }
        .alert(String(localized: "timeline.deleteMessage"), isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } })) {
            Button(String(localized: "common.delete"), role: .destructive) {
                guard let entry = deleting else { return }
                Task { await timeline.redact(entry) }
            }
            Button(String(localized: "common.cancel"), role: .cancel) {}
        } message: {
            Text(String(localized: "timeline.deleteMessageConfirm"))
        }
        .alert(String(localized: "timeline.report"), isPresented: Binding(get: { reporting != nil }, set: { if !$0 { reporting = nil } })) {
            TextField(String(localized: "common.reasonOptional"), text: $reportReason)
            Button(String(localized: "timeline.reportShort"), role: .destructive) {
                guard let entry = reporting else { return }
                let reason = reportReason.isEmpty ? nil : reportReason
                reportReason = ""
                Task {
                    if await timeline.reportMessage(entry, reason: reason) {
                        CopyToast.shared.show(String(localized: "timeline.reported"))
                    }
                }
            }
            Button(String(localized: "common.cancel"), role: .cancel) { reportReason = "" }
        } message: {
            Text(String(localized: "room.reportRoomDesc"))
        }
        .task {
            let details = try? await timeline.client.roomDetails(roomId: room.id)
            if details?.isEncrypted == false {
                linkPreviews = LinkPreviewLoader(client: timeline.client)
            }
        }
        .task {
            let (changes, continuation) = AsyncStream<Void>.makeStream(bufferingPolicy: .bufferingNewest(1))
            let subscription = timeline.client.watchStateChanges { [roomId = room.id] change in
                if change.roomId == roomId && change.eventType == "m.room.power_levels" { continuation.yield() }
            }
            continuation.onTermination = { _ in subscription.cancel() }
            await loadPermissions()
            for await _ in changes { await loadPermissions() }
        }
        .sheet(item: Binding(get: { profileUserId.map(IdentifiedString.init) }, set: { profileUserId = $0?.id })) { item in
            UserProfileSheet(userId: item.id, roomId: room.id)
        }
        .task(id: room.isTombstoned) {
            guard room.isTombstoned else { replacementRoom = nil; return }
            replacementRoom = (try? await timeline.client.roomSettings(roomId: room.id))?.tombstone?.replacementRoom
        }
        .task(id: room.id) {
            predecessorRoom = (try? await timeline.client.roomSettings(roomId: room.id))?.predecessor
        }
        .task { await timeline.start() }
        .onChange(of: timeline.hasLoaded && timeline.entries.isEmpty, initial: true) { _, nothingStored in
            if nothingStored { loadOlder() }
        }
        .onChange(of: prefs.groupImages, initial: true) { _, group in timeline.groupImages = group }
        .onChange(of: prefs.showJoinLeave, initial: true) { _, show in timeline.showJoinLeave = show }
        .onChange(of: prefs.developerMode, initial: true) { _, show in timeline.showStateEvents = show }
        .onChange(of: prefs.showProfileChanges, initial: true) { _, show in timeline.showProfileChanges = show }
        .fullScreenCover(item: $menuTarget, onDismiss: {
            afterMenu?()
            afterMenu = nil
        }) { target in
            MessageMenuOverlay(
                target: target,
                actions: actions,
                isPrivateRoom: room.isDirect,
                packs: reactionPacks,
                loadPacks: { await reactionPacks.load(session: session, roomId: room.id) }
            ) { then in
                afterMenu = then
                var transaction = Transaction()
                transaction.disablesAnimations = true
                withTransaction(transaction) { menuTarget = nil }
            }
            .presentationBackground(.clear)
        }
        .sheet(item: $reactionDetails, onDismiss: {
            if let entry = addAfterReactionDetails {
                addAfterReactionDetails = nil
                reactingTo = entry
            }
        }) { item in
            if let entry = timeline.entries.first(where: { $0.id == item.id }), !entry.reactions.isEmpty {
                ReactionDetailsSheet(
                    reactions: entry.reactions,
                    roomId: room.id,
                    canReact: canReact,
                    onToggle: { key in Task { await timeline.toggleReaction(key, on: entry) } },
                    onAdd: {
                        addAfterReactionDetails = entry
                        reactionDetails = nil
                    }
                )
            } else {
                Color.clear.onAppear { reactionDetails = nil }
            }
        }
        .sheet(item: $reactingTo) { entry in
            MediaPicker(tab: .emoji, store: reactionPacks, onEmoji: { emoji, image in
                Task { await timeline.toggleReaction(image?.url ?? emoji, on: entry) }
            }, onSticker: { _ in }, onGif: { _ in }, emojiOnly: true)
            .task { await reactionPacks.load(session: session, roomId: room.id) }
        }
        .onAppear {
            notifier.clear(roomId: room.id)
            if threadRoot == nil, !roomHidden { notifier.activeRoomId = room.id }
        }
        .onDisappear {
            if threadRoot == nil, notifier.activeRoomId == room.id { notifier.activeRoomId = nil }
            timeline.setTyping(false)
        }
    }

    private func startCall(video: Bool) {
        calls.showCallScreen = true
        guard !calls.isInCall(roomId: room.id) else { return }
        Task { await calls.join(room, session: session, intent: video ? "video" : "audio", ring: true) }
    }

    private func mediaReply(_ entry: ChatEntry) {
        showMedia = false
        showSettings = false
        replyTo = entry
        editing = nil
    }

    private func mediaShowInChat(_ entry: ChatEntry) {
        showMedia = false
        showSettings = false
        entry.eventId.map { notifier.eventToFocus = (room.id, $0) }
    }

    private func loadPermissions() async {
        if let permissions = (try? await timeline.client.roomDetails(roomId: room.id))?.permissions {
            canPin = permissions.pin
            canRedactOthers = permissions.redactOthers
        }
        canSendMessage = await session.canSendMessage(in: room.id)
        canReact = await session.canSendEvent("m.reaction", in: room.id)
        canRedactOwn = await session.canSendEvent("m.room.redaction", in: room.id)
    }

    private var viewerActions: MediaViewerActions {
        MediaViewerActions(
            reply: canSendMessage ? { replyTo = $0; editing = nil } : nil,
            react: canReact ? { key, entry in Task { await timeline.toggleReaction(key, on: entry) } } : nil,
            moreReactions: canReact ? { reactingTo = $0 } : nil,
            forward: { entry in forwarding = entry.eventId.map { ForwardTarget(id: $0, preview: entry.summary) } },
            showInChat: threadRoot == nil ? { entry in entry.eventId.map { notifier.eventToFocus = (room.id, $0) } } : nil,
            openAllMedia: { showMedia = true }
        )
    }

    private var actions: MessageActions {
        MessageActions(
            reply: { replyTo = $0; editing = nil },
            react: { key, entry in Task { await timeline.toggleReaction(key, on: entry) } },
            showReactions: { reactionDetails = IdentifiedString(id: $0.id) },
            edit: { editing = $0; replyTo = nil },
            delete: { deleting = $0 },
            vote: { answer, entry in Task { await timeline.vote(answer, in: entry) } },
            endPoll: { entry in Task { await timeline.endPoll(entry) } },
            roomId: room.id,
            openProfile: { profileUserId = $0 },
            jump: { if threadRoot == nil { notifier.eventToFocus = (room.id, $0) } else { threadJump = $0 } },
            openRoomLink: { link in
                Task {
                    RoomLinks.open(link, roomList: session.roomList, opener: roomOpener, preview: roomPreview,
                                   currentRoomId: room.id) { notifier.eventToFocus = ($0, $1) }
                }
            },
            roomName: { [roomList = session.roomList] link, text in
                MainActor.assumeIsolated { RoomLinks.knownName(link, text: text, roomList: roomList) }
            },
            pinnedIds: timeline.pinnedIds,
            canPin: canPin,
            canRedactOthers: canRedactOthers,
            canSendMessage: canSendMessage,
            canReact: canReact,
            canRedactOwn: canRedactOwn,
            togglePin: { entry in Task { await timeline.togglePin(entry) } },
            report: { reporting = $0 },
            viewSource: { entry in Task { sourceText = await timeline.source(of: entry).map(IdentifiedString.init) } },
            forward: { entry in forwarding = entry.eventId.map { ForwardTarget(id: $0, preview: entry.summary) } },
            editHistory: { entry in
                guard let eventId = entry.eventId else { return }
                Task {
                    do {
                        editHistory = EditHistory(versions: try await timeline.client.editHistory(roomId: room.id, eventId: eventId))
                    } catch {
                        CopyToast.shared.show(String(localized: "timeline.editHistoryFailed"))
                    }
                }
            },
            selectText: { selectingText = IdentifiedString(id: $0.copyableText ?? $0.summary) },
            openThread: threadRoot != nil ? nil : { entry in
                guard menuTarget == nil else { return }
                openThread = entry.eventId.map(IdentifiedString.init)
            },
            linkPreviews: linkPreviews,
            retry: { timeline.retrySending() },
            openMenu: { entry, frame, drag, link in
                // The menu fades in by itself; the cover's own slide-up would fight it
                var transaction = Transaction()
                transaction.disablesAnimations = true
                withTransaction(transaction) { menuTarget = MessageMenuTarget(entry: entry, frame: frame, drag: drag, link: link) }
            }
        )
    }

    private func timelineScroll(_ proxy: ScrollViewProxy) -> some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: WZ.Space.space0) {
                Color.clear
                    .frame(height: WZ.Space.space0)
                    .id(Self.bottomId)
                ForEach(timelineRows) { entry in
                    VStack(spacing: WZ.Space.space0) {
                        if let unreadEventId, entry.shows(unreadEventId) {
                            NewMessagesDivider {
                                self.unreadEventId = nil
                                unreadSeen = true
                            }
                            .onGeometryChange(for: Bool.self) { geometry in
                                let frame = geometry.frame(in: .global)
                                return frame.minY >= visualTopMargin && frame.maxY <= composerTop
                            } action: { lineOnScreen = $0 }
                        }
                        if let summary = entry.memberSummary, let group = entry.memberGroup {
                            let expanded = expandedMemberGroups.contains(group)
                            MemberRunRow(summary: summary, expanded: expanded) {
                                withAnimation(.easeOut(duration: WZ.MotionDuration.normal)) {
                                    if expanded { expandedMemberGroups.remove(group) } else { expandedMemberGroups.insert(group) }
                                }
                            }
                            if expanded {
                                TimelineRow(entry: entry, actions: actions, isPrivateRoom: room.isDirect)
                                    .background(highlightedId == entry.id ? theme.accent.opacity(0.18) : .clear)
                            }
                        } else {
                            TimelineRow(entry: entry, actions: actions, isPrivateRoom: room.isDirect)
                                .background(highlightedId == entry.id ? theme.accent.opacity(0.18) : .clear)
                        }
                    }
                        .modifier(PassingFloatingDate(entry: entry, floatingDate: floatingDate, top: visualTopMargin))
                        .flippedVertically()
                        .modifier(MessageContextMenu(entry: entry, actions: actions))
                        .id(entry.id)
                }
                Group {
                    if timeline.reachedStart && threadRoot != nil {
                        EmptyView()
                    } else if timeline.reachedStart {
                        VStack(spacing: WZ.Space.space0) {
                            if let predecessorRoom {
                                PredecessorNotice { Task { await openPredecessor(predecessorRoom) } }
                            }
                            TimelineStart(room: room)
                        }
                    } else {
                        // Skeleton rows that load the next page of history only once they
                        // actually scroll into view.
                        TimelinePlaceholder()
                    }
                }
                .flippedVertically()
            }
            .scrollTargetLayout()
        }
        .onScrollTargetVisibilityChange(idType: String.self) { notePlace($0) }
        .onScrollTargetVisibilityChange(idType: String.self, threshold: 0.01) { visible in
            let visible = Set(visible)
            if let top = timeline.entries.first(where: { visible.contains($0.id) }) { floatingDate.show(top.timestamp) }
        }
        // Read the real scroll position: lazily built rows that leave the screen stop
        // reporting their own geometry, so they can't tell us what's visible.
        .onScrollGeometryChange(for: ScrollEdges.self) { geometry in
            ScrollEdges(geometry)
        } action: { _, edges in
            isAtBottom = edges.atBottom
            if edges.farFromBottom != farFromBottom {
                withAnimation(.spring(duration: WZ.MotionDuration.slow)) { farFromBottom = edges.farFromBottom }
            }
            if edges.atBottom || (!isUserScrolling && edges.bottomGap < 150) {
                newWhileAway = 0
                userScrolledAway = false
            } else if isUserScrolling, !keyboardMoving, let start = dragStartGap,
                      edges.bottomGap - start > 150 {
                userScrolledAway = true
            }
            backAnchorVisible = edges.nearTop
            fillsScreen = edges.fillsScreen
            if edges.atBottom, !timeline.isLive { loadNewer() }
            // Load history only while you're scrolling up to it (or the chat is too short
            // to scroll), one page at a time, so it never runs away on its own.
            if edges.nearTop && (isUserScrolling || !edges.fillsScreen) { loadOlder() }
        }
        .scrollDismissesKeyboard(.interactively)
        .onScrollPhaseChange { _, phase, context in
            isUserScrolling = phase == .interacting || phase == .decelerating
            if phase == .interacting, dragStartGap == nil {
                dragStartGap = ScrollEdges(context.geometry).bottomGap
            } else if phase == .idle {
                dragStartGap = nil
            }
            if phase == .interacting, fillsScreen {
                floatingDate.scrollingStarted()
            } else if !isUserScrolling {
                floatingDate.scrollingEnded()
            }
            if phase == .interacting { placeLost = false }
            if phase == .interacting, backAnchorVisible { loadOlder() }
        }
    }

    private func openPredecessor(_ roomId: String) async {
        if session.roomList?.room(id: roomId) != nil {
            roomOpener.open(roomId, false)
            return
        }
        guard let details = try? await timeline.client.roomDetails(roomId: roomId) else {
            roomOpener.open(roomId, false)
            return
        }
        let settings = try? await timeline.client.roomSettings(roomId: roomId)
        openedPredecessor = RoomSummary(
            id: details.id, name: details.name, hasOwnName: false, avatarUrl: details.avatarUrl, isDirect: details.isDirect,
            isInvite: false, isFavourite: details.isFavourite, unreadMessages: 0, unreadMentions: 0, unreadThreads: 0,
            unreadNotifications: 0, markedUnread: false, isVoice: false, isForum: false, isLowPriority: false,
            isTombstoned: settings?.tombstone != nil, isEncrypted: details.isEncrypted, topic: details.topic,
            canonicalAlias: details.canonicalAlias, memberCount: details.memberCount, callParticipants: [],
            inCall: false, inCallElsewhere: false, isSpace: details.isSpace, isKnocked: false, isEmpty: false,
            canSendMessages: false
        )
    }

    private var collapsedMemberGroups: Set<String> {
        Set(timeline.entries.compactMap { entry in
            entry.memberSummary == nil ? nil : entry.memberGroup.flatMap { expandedMemberGroups.contains($0) ? nil : $0 }
        })
    }

    private var timelineRows: [ChatEntry] {
        let collapsed = collapsedMemberGroups
        guard !collapsed.isEmpty else { return timeline.entries.reversed() }
        return timeline.entries.reversed().filter { entry in
            guard entry.memberSummary == nil, let group = entry.memberGroup else { return true }
            return !collapsed.contains(group)
        }
    }

    private func visibleId(_ id: String) -> String {
        guard let group = timeline.entries.first(where: { $0.id == id })?.memberGroup,
              collapsedMemberGroups.contains(group) else { return id }
        return group
    }

    private func openAtFirstUnread(_ proxy: ScrollViewProxy) async {
        defer {
            opening = false
            Task {
                try? await Task.sleep(for: .milliseconds(150))
                settled = true
            }
        }
        guard threadRoot == nil else { return }
        unreadEventId = timeline.unreadStart?.eventId
        guard !jumping, let id = timeline.openAt, timeline.entries.contains(where: { $0.id == id }) else { return }
        userScrolledAway = true
        // The second time, the row is laid out with its line above it
        for _ in 0..<2 {
            try? await Task.sleep(for: .milliseconds(80))
            proxy.scrollTo(visibleId(id), anchor: .bottom)
        }
    }

    private func jumpToUnread(_ proxy: ScrollViewProxy) async {
        jumping = true
        defer { jumping = false }
        guard let entry = await timeline.showUnread() else {
            CopyToast.shared.show(String(localized: "timeline.messageNotFound"))
            return
        }
        unreadEventId = entry.eventId
        userScrolledAway = true
        try? await Task.sleep(for: .milliseconds(100))
        withAnimation(.easeOut(duration: WZ.MotionDuration.slow)) { proxy.scrollTo(entry.id, anchor: .bottom) }
        try? await Task.sleep(for: .seconds(WZ.MotionDuration.slow))
        unreadSeen = true
    }

    private func unreadBar(_ proxy: ScrollViewProxy) -> some View {
        VStack(spacing: WZ.Space.space0) {
            if showsUnreadBar, let start = timeline.unreadStart {
                UnreadBar(start: start) {
                    Task { await jumpToUnread(proxy) }
                } onDismiss: {
                    unreadSeen = true
                    Task { await session.roomList?.markAsRead([room]) }
                }
                .padding(.top, callBarHeight + WZ.Space.space3)
                .transition(.move(edge: .top).combined(with: .opacity))
            }
            // Three bars at once would be too much
            if !showsUnreadBar || callBarHeight == 0 {
                FloatingDatePill(floatingDate: floatingDate)
                    .padding(.top, WZ.Space.space3 + (showsUnreadBar ? 0 : callBarHeight))
            }
        }
        .animation(.easeOut(duration: WZ.MotionDuration.normal), value: showsUnreadBar)
        .onChange(of: readUpTo) { _, latest in
            guard latest != nil else { return }
            lastReadId = timeline.entries.last { $0.eventId != nil }?.eventId
            Task { await timeline.markAsRead(sendReceipts: prefs.sendReadReceipts) }
        }
        .onChange(of: timeline.entries.last?.id) { moveUnreadLine() }
        .onChange(of: settled && lineOnScreen) { _, seen in
            if seen { unreadSeen = true }
        }
    }

    private var showsUnreadBar: Bool {
        settled && !jumping && !unreadSeen && !lineOnScreen && timeline.unreadStart != nil
    }

    /// The newest message while it's on screen, which is when the room counts as read
    private var readUpTo: String? {
        guard settled, !jumping, isShown, !placeLost, isAtBottom, timeline.isLive else { return nil }
        return timeline.entries.last?.id
    }

    private var isShown: Bool {
        scenePhase == .active && !roomHidden && !showThreads && !showSettings && !showMedia
            && !timeline.showsMediaViewer && !calls.showCallScreen && openThread == nil && openedPredecessor == nil
    }

    /// The first message that arrived while you weren't reading gets the line
    private func moveUnreadLine() {
        guard threadRoot == nil, settled, !isShown || userScrolledAway || !timeline.isLive,
              let lastReadId, let read = timeline.entries.lastIndex(where: { $0.shows(lastReadId) }),
              let first = timeline.entries[(read + 1)...].first(where: { $0.isContent && !$0.isOwn && $0.eventId != nil })
        else { return }
        self.lastReadId = nil
        unreadEventId = first.eventId
    }

    // SDK workaround (0.21): after a gap in the sync only the newest messages stay, so go back to your place
    private func returnToPlace(in entries: [ChatEntry], _ proxy: ScrollViewProxy) {
        guard let eventId = place.eventId, place.isLive, timeline.isLive, !jumping, !entries.isEmpty,
              let oldest = timeline.entries.first(where: { $0.eventId != nil })?.eventId,
              !entries.contains(where: { $0.shows(oldest) || $0.shows(eventId) }) else { return }
        place.eventId = nil
        placeLost = true
        jumping = true
        Task {
            if await jump(to: eventId, proxy, isReturn: true) { placeLost = false }
            jumping = false
        }
    }

    private func notePlace(_ visible: [String]) {
        guard userScrolledAway else {
            place.eventId = nil
            return
        }
        let ids = Set(visible)
        let shown = timeline.entries.filter { $0.eventId != nil && ids.contains($0.id) }
        guard !shown.isEmpty else { return }
        place.eventId = shown[shown.count / 2].eventId
        place.isLive = timeline.isLive
    }

    private func loadNewer() {
        guard positioned, !opening, !jumping, !loadingNewer else { return }
        loadingNewer = true
        Task {
            _ = await timeline.paginateForwards()
            loadingNewer = false
        }
    }

    @discardableResult
    private func jump(to eventId: String, _ proxy: ScrollViewProxy, isReturn: Bool = false) async -> Bool {
        await timeline.start()
        for _ in 0..<100 where !settled {
            try? await Task.sleep(for: .milliseconds(50))
        }
        if notifier.opensAtMention(room.id) || timeline.entry(eventId: eventId) == nil { await timeline.goLive() }
        guard await timeline.show(eventId: eventId),
              let entry = timeline.entries.first(where: { $0.eventId == eventId || $0.galleryItems.contains { $0.eventId == eventId } })
        else {
            if !isReturn { CopyToast.shared.show(String(localized: "timeline.messageNotFound")) }
            return false
        }
        if let group = entry.memberGroup { expandedMemberGroups.insert(group) }
        if let start = timeline.unreadStart?.timestamp, entry.timestamp < Date(timeIntervalSince1970: TimeInterval(start) / 1000) {
            unreadSeen = true
        }
        userScrolledAway = true
        try? await Task.sleep(for: .milliseconds(100))
        if isReturn {
            proxy.scrollTo(visibleId(entry.id), anchor: .center)
            return true
        }
        withAnimation(.easeOut(duration: WZ.MotionDuration.slow)) { proxy.scrollTo(entry.id, anchor: .center) }
        withAnimation { highlightedId = entry.id }
        try? await Task.sleep(for: .seconds(2))
        withAnimation(.easeOut(duration: 0.6)) { highlightedId = nil }
        return true
    }

    private func scrollToNewest(_ proxy: ScrollViewProxy) {
        proxy.scrollTo(Self.bottomId, anchor: .top)
    }

    /// Loads older messages. They're added at the far
    /// end of the flipped list, so nothing on screen moves. Keeps going only while the chat
    /// is too short to fill the screen.
    private func loadOlder() {
        guard !loadingOlder, !timeline.reachedStart else { return }
        loadingOlder = true
        Task {
            defer { loadingOlder = false }
            repeat {
                await timeline.paginateBackwards()
                try? await Task.sleep(for: .milliseconds(80))
            } while !fillsScreen && !timeline.reachedStart && !Task.isCancelled
        }
    }
}

/// The message in the middle of the screen while you're scrolled up. A class, so noting it
/// while scrolling doesn't redraw the chat.
private final class ReadingPlace {
    var eventId: String?
    var isLive = true
}

/// The day of the messages at the top, shown while you scroll. A class for the same reason.
@MainActor @Observable
private final class FloatingDate {
    private var day: Date?
    private var isScrolling = false
    private var passingDays: [String: Date] = [:]
    @ObservationIgnored var bottom: CGFloat = 0
    @ObservationIgnored private var hiding: Task<Void, Never>?

    var shownDay: Date? { isScrolling ? passingDays.values.max() ?? day : nil }

    func show(_ date: Date) {
        if let day, Calendar.current.isDate(day, inSameDayAs: date) { return }
        day = date
    }

    func setPassing(_ divider: ChatEntry, _ passes: Bool) {
        guard passes != (passingDays[divider.id] != nil) else { return }
        passingDays[divider.id] = passes ? divider.timestamp : nil
    }

    func scrollingStarted() {
        hiding?.cancel()
        if !isScrolling { isScrolling = true }
    }

    func scrollingEnded() {
        guard isScrolling else { return }
        hiding?.cancel()
        hiding = Task {
            try? await Task.sleep(for: .seconds(1))
            if !Task.isCancelled { isScrolling = false }
        }
    }
}

/// While the chat's own date line passes the floating date, both show the same day
private struct PassingFloatingDate: ViewModifier {
    let entry: ChatEntry
    let floatingDate: FloatingDate
    let top: CGFloat

    func body(content: Content) -> some View {
        if case .dateDivider = entry.kind {
            content
                .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { frame in
                    floatingDate.setPassing(entry, frame.maxY > top && frame.minY < floatingDate.bottom)
                }
                .onDisappear { floatingDate.setPassing(entry, false) }
        } else {
            content
        }
    }
}

private struct FloatingDatePill: View {
    let floatingDate: FloatingDate
    @Environment(\.theme) private var theme

    var body: some View {
        Text(verbatim: " ")
            .font(.wizard(WZ.FontSize.sm, .semibold))
            .padding(.vertical, WZ.Space.space2)
            .frame(maxWidth: .infinity)
            .onGeometryChange(for: CGFloat.self) { $0.frame(in: .global).maxY } action: { floatingDate.bottom = $0 }
            .overlay {
                if let day = floatingDate.shownDay {
                    Text(TimelineRow.dateText(day, weekday: true))
                        .font(.wizard(WZ.FontSize.sm, .semibold))
                        .foregroundStyle(theme.textPrimary)
                        .padding(.horizontal, WZ.Space.space5)
                        .padding(.vertical, WZ.Space.space2)
                        .floatingGlass(in: Capsule())
                        .fixedSize()
                        .transition(.opacity)
                }
            }
            .animation(.easeOut(duration: WZ.MotionDuration.normal), value: floatingDate.shownDay)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

private struct ScrollEdges: Equatable {
    let nearTop: Bool
    let atBottom: Bool
    let farFromBottom: Bool
    let fillsScreen: Bool
    let bottomGap: CGFloat

    init(_ geometry: ScrollGeometry) {
        let bottomGap = geometry.contentOffset.y + geometry.contentInsets.top
        let topGap = geometry.contentSize.height + geometry.contentInsets.bottom
            - (geometry.contentOffset.y + geometry.containerSize.height)
        nearTop = topGap < 240
        self.bottomGap = bottomGap
        atBottom = bottomGap < 80
        farFromBottom = bottomGap > geometry.containerSize.height
        fillsScreen = geometry.contentSize.height + geometry.contentInsets.top + geometry.contentInsets.bottom
            > geometry.containerSize.height + 240
    }
}

private struct NewMessagesDivider: View {
    let onDismiss: () -> Void
    @Environment(\.theme) private var theme

    var body: some View {
        HStack(spacing: WZ.Space.space4) {
            Rectangle().fill(theme.accent).frame(height: WZ.BorderWidth.thin)
            Text(String(localized: "timeline.unreadMessages").uppercased())
                .font(.wizard(WZ.FontSize.xs, .bold))
                .tracking(0.4)
                .foregroundStyle(theme.accent)
                .fixedSize()
            Rectangle().fill(theme.accent).frame(height: WZ.BorderWidth.thin)
            Button(action: onDismiss) {
                Image(systemName: "xmark")
                    .font(.system(size: 8, weight: .bold))
                    .foregroundStyle(.white)
                    .frame(width: 16, height: 16)
                    .background(theme.accent.opacity(0.8), in: Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(String(localized: "common.dismiss"))
        }
        .padding(.horizontal, WZ.Space.space6)
        .padding(.vertical, WZ.Space.space3)
    }
}

private struct MemberRunRow: View {
    let summary: ChatEntry.MemberRunSummary
    let expanded: Bool
    let toggle: () -> Void
    @Environment(\.theme) private var theme
    @EnvironmentObject private var prefs: AppPreferences

    private func caret(up: Bool) -> some View {
        Text(Image("ph-caret-down-regular"))
            .font(.system(size: WZ.SizeIcon.xs, weight: .semibold))
            .rotationEffect(.degrees(up ? 180 : 0))
    }

    var body: some View {
        if expanded {
            Button(action: toggle) {
                HStack(alignment: .firstTextBaseline, spacing: WZ.Space.space3) {
                    Text(String(localized: "common.collapse"))
                        .font(.wizard(WZ.FontSize.xs, .semibold))
                        .frame(maxWidth: prefs.centersSystemRows ? nil : .infinity, alignment: .leading)
                    caret(up: true)
                }
                .foregroundStyle(theme.textMuted)
                .systemRow()
                .padding(.vertical, WZ.Space.space2)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .padding(.top, WZ.Space.space1)
        } else {
            Button(action: toggle) {
                HStack(alignment: .firstTextBaseline, spacing: WZ.Space.space3) {
                    InlineAvatarText(
                        users: summary.users.prefix(5).map { ($0.name ?? $0.userId, $0.avatarUrl, $0.userId) },
                        text: Text(summary.text)
                    )
                    .frame(maxWidth: prefs.centersSystemRows ? nil : .infinity, alignment: .leading)
                    caret(up: false)
                }
                .foregroundStyle(theme.textMuted)
                .systemRow()
                .padding(.vertical, WZ.Space.space1)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(summary.text)
            .accessibilityHint(String(localized: "common.expand"))
            .accessibilityAddTraits(.isButton)
        }
    }
}

extension AppPreferences {
    /// In Classic, what the app reports sits in the middle; what people send doesn't
    var centersSystemRows: Bool { messageLayout == .classic }
}

private struct SystemRow: ViewModifier {
    @EnvironmentObject private var prefs: AppPreferences

    func body(content: Content) -> some View {
        let centered = prefs.centersSystemRows
        content
            .multilineTextAlignment(centered ? .center : .leading)
            .frame(maxWidth: .infinity, alignment: centered ? .center : .leading)
            .padding(.leading, centered ? WZ.Space.space6 : WZ.Space.space6 + WZ.SizeAvatar.md + WZ.Space.space5)
            .padding(.trailing, WZ.Space.space6)
    }
}

private extension View {
    func systemRow() -> some View { modifier(SystemRow()) }
}

private struct InlineAvatarText: View {
    let users: [(name: String, url: String?, id: String)]
    let text: Text
    var openProfile: ((String) -> Void)? = nil
    @Environment(\.theme) private var theme
    @Environment(\.layoutDirection) private var direction

    private static let overlap = WZ.Space.space2
    private static let gap = WZ.Space.space3

    private var font: UIFont { Font.wizardUIFont(WZ.FontSize.sm) }
    private var size: CGFloat { ceil(font.lineHeight) }
    private var drop: CGFloat { (size - font.capHeight) / 2 }
    private var stackWidth: CGFloat {
        users.isEmpty ? 0 : CGFloat(users.count) * size - CGFloat(users.count - 1) * Self.overlap + Self.gap
    }

    var body: some View {
        let spacer = Text(Image(size: CGSize(width: stackWidth, height: size)) { _ in })
            .baselineOffset(-drop)
        (users.isEmpty ? text : spacer + text)
            .font(.wizard(WZ.FontSize.sm))
            .accessibilityLabel(text)
            .overlayPreferenceValue(Text.LayoutKey.self) { layouts in
                if !users.isEmpty {
                    GeometryReader { geometry in
                        if let layout = layouts.first, let line = layout.layout.first {
                            let origin = geometry[layout.origin]
                            let start = origin.x + line.typographicBounds.rect.minX
                            let end = origin.x + line.typographicBounds.rect.maxX
                            avatars
                                .padding(.leading, max(0, direction == .rightToLeft ? geometry.size.width - end : start))
                                .offset(y: origin.y + line.origin.y + drop - size)
                        }
                    }
                }
            }
    }

    private var avatars: some View {
        HStack(spacing: -Self.overlap) {
            ForEach(users, id: \.id) { user in
                AvatarView(name: user.name, url: user.url, id: user.id, size: size)
                    .overlay(Circle().stroke(theme.bgPrimary, lineWidth: WZ.BorderWidth.thin))
                    .onTapGesture { openProfile?(user.id) }
                    .allowsHitTesting(openProfile != nil)
            }
        }
        .accessibilityHidden(true)
    }
}

private struct UnreadBar: View {
    let start: UnreadStart
    let onJump: () -> Void
    let onDismiss: () -> Void
    @Environment(\.theme) private var theme

    private var label: String {
        guard start.count > 0 else { return String(localized: "timeline.unreadMessages") }
        return L10n.format(start.more ? "timeline.newMessagesOver" : "timeline.newMessages", start.count)
    }

    var body: some View {
        HStack(spacing: WZ.Space.space0) {
            Button(action: onJump) {
                HStack(spacing: WZ.Space.space3) {
                    Image("ph-arrow-up-regular")
                        .font(.system(size: WZ.SizeIcon.xs, weight: .semibold))
                    Text(label)
                        .font(.wizard(WZ.FontSize.md, .semibold))
                        .lineLimit(1)
                }
                .padding(.leading, WZ.Space.space6)
                .padding(.trailing, WZ.Space.space3)
                .frame(minHeight: WZ.Space.space10)
                .contentShape(Rectangle())
            }
            .accessibilityHint(String(localized: "timeline.jumpToUnread"))
            Button(action: onDismiss) {
                Image("ph-x-regular")
                    .font(.system(size: WZ.SizeIcon.xs, weight: .semibold))
                    .frame(width: WZ.Space.space10, height: WZ.Space.space10)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel(String(localized: "common.markRead"))
        }
        .buttonStyle(.plain)
        .foregroundStyle(theme.textPrimary)
        .floatingGlass(in: Capsule())
    }
}

private struct JumpToNewestButton: View {
    let newCount: Int
    let action: () -> Void
    @Environment(\.theme) private var theme

    var body: some View {
        Button(action: action) {
            Image("ph-caret-down-regular")
                .font(.system(size: WZ.SizeIcon.sm, weight: .semibold))
                .foregroundStyle(theme.textPrimary)
                .frame(width: WZ.Space.space10, height: WZ.Space.space10)
                .contentShape(Circle())
                .floatingGlass(in: Circle())
                .overlay(alignment: .top) {
                    if newCount > 0 {
                        Text(newCount > 99 ? "99+" : "\(newCount)")
                            .font(.wizard(WZ.FontSize.xs, .bold).monospacedDigit())
                            .foregroundStyle(theme.textOnAccent)
                            .padding(.horizontal, WZ.Space.space2)
                            .frame(minWidth: WZ.Space.space7, minHeight: WZ.Space.space7)
                            .background(theme.accent, in: Capsule())
                            .offset(y: -WZ.Space.space4)
                    }
                }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(newCount > 0 ? L10n.format("timeline.jumpToNewestNew", newCount) : String(localized: "timeline.jumpToNewest"))
        .sensoryFeedback(.impact(weight: .light), trigger: newCount)
    }
}

private struct TimelinePlaceholder: View {
    @Environment(\.theme) private var theme
    @State private var pulse = false

    var body: some View {
        VStack(alignment: .leading, spacing: WZ.Space.space6) {
            row(0.55, 0.35)
            row(0.7, 0.5)
            row(0.45, 0.6)
        }
        .padding(.horizontal, WZ.Space.space6)
        .padding(.vertical, WZ.Space.space5)
        .opacity(pulse ? 1 : 0.5)
        .animation(.easeInOut(duration: 0.8).repeatForever(), value: pulse)
        .onAppear { pulse = true }
        .accessibilityLabel(String(localized: "timeline.loadingOlderMessages"))
    }

    private func row(_ first: CGFloat, _ second: CGFloat) -> some View {
        HStack(alignment: .top, spacing: WZ.Space.space5) {
            Circle().fill(theme.fill).frame(width: WZ.Space.space9, height: WZ.Space.space9)
            GeometryReader { geometry in
                VStack(alignment: .leading, spacing: WZ.Space.space4) {
                    Capsule().fill(theme.fill).frame(width: geometry.size.width * first, height: WZ.Space.space5)
                    Capsule().fill(theme.fill).frame(width: geometry.size.width * second, height: WZ.Space.space5)
                }
            }
            .frame(height: WZ.Space.space9)
        }
    }
}

private struct ThreadTitle: View {
    let room: RoomSummary
    let title: String?
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: WZ.Space.space0) {
            Text(title ?? String(localized: "timeline.threadPanel"))
                .font(.wizard(WZ.FontSize.lg, .semibold))
                .foregroundStyle(theme.textPrimary)
            Text(room.displayName)
                .font(.wizard(WZ.FontSize.xs))
                .foregroundStyle(theme.textMuted)
        }
        .lineLimit(1)
        .frame(maxWidth: WZ.Size.sidebar)
    }
}

struct RoomTitle: View {
    let room: RoomSummary
    var maxWidth: CGFloat = WZ.Size.sidebar
    var avatarSize: CGFloat = WZ.SizeAvatar.sm

    /// Shrinks the title (it truncates) so the bar's buttons never fold into an overflow menu
    static func maxWidth(barWidth: CGFloat, buttons: Int) -> CGFloat {
        guard barWidth > 0 else { return WZ.Size.sidebar }
        let taken = WZ.Space.space11 * CGFloat(buttons + 1) + WZ.Space.space6 * 5
        return min(WZ.Size.sidebar, max(WZ.Space.space11, barWidth - taken))
    }
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: WZ.Space.space0) {
            HStack(spacing: WZ.Space.space3) {
                if prefs.showRoomAvatars || room.isDirect {
                    AvatarView(name: room.displayName, url: room.avatarUrl, id: room.avatarId, size: avatarSize, initial: !room.showsPerson)
                }
                Text(room.title)
                    .italic(room.isEmpty)
                    .font(.wizard(WZ.FontSize.lg, .semibold))
                    .foregroundStyle(theme.textPrimary)
            }
        }
        .lineLimit(1)
        .frame(maxWidth: maxWidth, alignment: .leading)
    }
}

private struct PredecessorNotice: View {
    let open: () -> Void
    @Environment(\.theme) private var theme

    private var text: AttributedString {
        var notice = AttributedString(String(localized: "timeline.roomUpgradedFrom") + " ")
        notice.foregroundColor = theme.textMuted
        var link = AttributedString(String(localized: "timeline.viewOldRoom"))
        link.font = .wizard(WZ.FontSize.sm, .semibold)
        link.foregroundColor = theme.control
        link.link = URL(string: "wizardchat-notice:previous-room")
        return notice + link
    }

    var body: some View {
        Text(text)
            .font(.wizard(WZ.FontSize.sm))
            .environment(\.openURL, OpenURLAction { _ in
                open()
                return .handled
            })
            .systemRow()
            .padding(.top, WZ.Space.space6)
    }
}

private struct TimelineStart: View {
    let room: RoomSummary
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(spacing: WZ.Space.space4) {
            AvatarView(name: room.displayName, url: room.avatarUrl, id: room.avatarId, size: WZ.SizeAvatar.xl, initial: !room.showsPerson)
                .padding(.bottom, WZ.Space.space2)
            Text(room.title)
                .italic(room.isEmpty)
                .font(.wizard(WZ.FontSize.xxl, .bold))
                .foregroundStyle(theme.textPrimary)
            Text(String(localized: "timeline.thisIsTheStart"))
                .font(.wizard(WZ.FontSize.md))
                .foregroundStyle(theme.textMuted)
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, WZ.Space.space6)
        .padding(.top, WZ.Space.space9)
        .padding(.bottom, WZ.Space.space5)
    }
}

private struct TimelineRow: View {
    let entry: ChatEntry
    let actions: MessageActions
    let isPrivateRoom: Bool
    private static let profileScheme = "wizardchat-profile:"
    @Environment(\.theme) private var theme
    @EnvironmentObject private var prefs: AppPreferences

    private func systemText(_ subject: ChatEntry.SystemSubject) -> AttributedString {
        subject.spans.enumerated().reduce(into: AttributedString()) { text, item in
            var part = AttributedString(item.element.text)
            if item.element.userId != nil { part.link = URL(string: Self.profileScheme + String(item.offset)) }
            text += part
        }
    }

    var body: some View {
        switch entry.kind {
        case .dateDivider(let date):
            HStack(spacing: WZ.Space.space4) {
                Rectangle().fill(theme.border).frame(height: WZ.BorderWidth.thin)
                Text(Self.dateText(date))
                    .font(.wizard(WZ.FontSize.sm, .semibold))
                    .foregroundStyle(theme.textMuted)
                    .fixedSize()
                Rectangle().fill(theme.border).frame(height: WZ.BorderWidth.thin)
            }
            .padding(.horizontal, WZ.Space.space6)
            .padding(.top, WZ.Space.space6)
            .padding(.bottom, WZ.Space.space3)
        case .system(let text, _, _, let subject):
            InlineAvatarText(
                users: subject.map { [($0.name, $0.avatarUrl, $0.userId)] } ?? [],
                text: Text(subject.map(systemText) ?? AttributedString(text)),
                openProfile: actions.openProfile
            )
                .foregroundStyle(theme.textMuted)
                .tint(theme.textMuted)
                .environment(\.openURL, OpenURLAction { url in
                    guard let spans = subject?.spans, let index = Int(url.absoluteString.dropFirst(Self.profileScheme.count)),
                          spans.indices.contains(index), let userId = spans[index].userId else { return .discarded }
                    actions.openProfile(userId)
                    return .handled
                })
                .systemRow()
                .padding(.vertical, WZ.Space.space1)
                .contentShape(Rectangle())
                .onLongPressGesture(minimumDuration: 0.35) {
                    if prefs.developerMode && entry.eventId != nil { actions.viewSource(entry) }
                }
        case .call(let call):
            CallTile(call: call, roomId: actions.roomId, openProfile: actions.openProfile)
                .systemRow()
                .padding(.vertical, WZ.Space.space1)
        default:
            MessageRow(entry: entry, actions: actions, isPrivateRoom: isPrivateRoom)
        }
    }

    static func dateText(_ date: Date, weekday: Bool = false) -> String {
        if Calendar.current.isDateInToday(date) { return String(localized: "timeline.dateToday") }
        if Calendar.current.isDateInYesterday(date) { return String(localized: "timeline.dateYesterday") }
        let style = Date.FormatStyle.dateTime.month(.wide).day().year()
        return date.formatted(weekday ? style.weekday(.wide) : style)
    }
}

struct MessageRow: View {
    @Environment(\.timeFormat) private var timeFormat
    let entry: ChatEntry
    var actions: MessageActions?
    var isPrivateRoom = true
    var roomId: String?
    var sampleRole: MemberRole?
    /// Outside the chat: no bubbles, and the date next to the time
    var isListItem = false
    @EnvironmentObject private var prefs: AppPreferences
    @EnvironmentObject private var roles: RoleStore
    @Environment(\.theme) private var theme
    @Environment(\.mediaLoader) private var mediaLoader
    @State private var spoilersRevealed = false
    @State private var showFailed = false
    @State private var swipe: CGFloat = 0
    @Environment(\.replySwipesLeft) private var replySwipesLeft
    @Environment(\.messagePressed) private var messagePressed
    private static let replyThreshold: CGFloat = 64

    private var scale: CGFloat { prefs.chatScale }
    private var spacing: CGFloat { prefs.chatSpacing }
    private var isClassic: Bool { !isListItem && prefs.messageLayout == .classic }
    private var isCompact: Bool { !isListItem && prefs.messageLayout == .compact }
    private var alignRight: Bool { isClassic && entry.isOwn && prefs.alignOwnRight }
    private static let editedURL = URL(string: "wizardchat-internal://edit-history")!
    private var editedLink: AttributedString {
        var text = AttributedString(String(localized: "timeline.edited"))
        text.link = Self.editedURL
        text.foregroundColor = theme.textMuted
        return text
    }
    private var senderRole: MemberRole? { sampleRole ?? roles.role(of: entry.sender, in: actions?.roomId ?? roomId) }

    private var isMessageText: Bool {
        if case .message = entry.kind { true } else { false }
    }


    private var isText: Bool {
        switch entry.kind {
        case .message, .redacted, .undecryptable: return true
        default: return false
        }
    }

    var body: some View {
        HStack(alignment: .top, spacing: WZ.Space.space5) {
            if isCompact {
                EmptyView()
            } else if entry.isGrouped || alignRight {
                Color.clear.frame(width: WZ.SizeAvatar.md, height: WZ.Space.space0)
            } else {
                AvatarView(name: entry.senderName, url: entry.senderAvatarUrl, id: entry.colorId, size: WZ.SizeAvatar.md)
                    .padding(.top, WZ.Space.space1)
                    .onTapGesture { actions?.openProfile(entry.sender) }
                    .allowsHitTesting(actions != nil)
                    .accessibilityAddTraits(.isButton)
            }
            VStack(alignment: .trailing, spacing: WZ.Space.space0) {
                VStack(alignment: alignRight ? .trailing : .leading, spacing: WZ.Space.space0) {
                    if isCompact {
                        if !isMessageText {
                            HStack(alignment: .firstTextBaseline, spacing: WZ.Space.space3) {
                                Text(entry.timestamp.timeText(timeFormat))
                                    .font(.wizard(WZ.FontSize.xs * scale))
                                    .foregroundStyle(theme.textMuted)
                                RoleNameLabel(name: entry.senderName, role: senderRole, userId: entry.colorId,
                                              font: .wizard(WZ.FontSize.md * scale, .semibold), size: WZ.FontSize.md * scale)
                                    .onTapGesture { actions?.openProfile(entry.sender) }
                                    .allowsHitTesting(actions != nil)
                                personaVia
                            }
                        }
                    } else if !entry.isGrouped {
                        HStack(alignment: .firstTextBaseline, spacing: WZ.Space.space4) {
                            if !alignRight {
                                RoleNameLabel(name: entry.senderName, role: senderRole, userId: entry.colorId,
                                              font: .wizard(WZ.FontSize.md * scale, .semibold), size: WZ.FontSize.md * scale)
                                    .onTapGesture { actions?.openProfile(entry.sender) }
                                    .allowsHitTesting(actions != nil)
                                personaVia
                            }
                            Text(isListItem ? entry.timestamp.dateTimeText(timeFormat) : entry.timestamp.timeText(timeFormat))
                                .font(.wizard(WZ.FontSize.sm * scale))
                                .lineLimit(1)
                                .foregroundStyle(theme.textMuted)
                            if let eventId = entry.eventId, actions?.pinnedIds.contains(eventId) == true {
                                Image("ph-push-pin-regular")
                                    .font(.system(size: WZ.SizeIcon.xs * scale, weight: .semibold))
                                    .foregroundStyle(theme.textMuted)
                                    .accessibilityLabel(String(localized: "timeline.pinned"))
                            }
                        }
                        .padding(.bottom, WZ.Space.space2)
                    }
                    if let quote = entry.replyTo {
                        ReplyQuoteView(quote: quote, isPrivateRoom: isPrivateRoom, roomId: actions?.roomId ?? roomId)
                            .contentShape(Rectangle())
                            .onTapGesture {
                                guard let actions, !quote.eventId.isEmpty else { return }
                                actions.jump(quote.eventId)
                            }
                            .allowsHitTesting(actions != nil)
                    }
                    HStack(alignment: .bottom, spacing: WZ.Space.space3) {
                        forwardedFrame
                            .opacity(entry.isSending && !entry.sendFailed && !entry.showsUpload ? 0.5 : 1)
                            .scaleEffect(messagePressed ? 1.05 : 1)
                        if entry.sendFailed {
                            Button { showFailed = true } label: {
                                Image("ph-warning-circle-regular")
                                    .font(.system(size: WZ.SizeIcon.md))
                                    .foregroundStyle(theme.danger)
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(String(localized: "timeline.notSent"))
                            .confirmationDialog(String(localized: "timeline.notSentTitle"), isPresented: $showFailed, titleVisibility: .visible) {
                                Button(String(localized: "composer.voice.retry")) { actions?.retry() }
                                Button(String(localized: "common.delete"), role: .destructive) { actions?.delete(entry) }
                            }
                        }
                    }
                    if case .message(let body, _, _) = entry.kind,
                       let pick = LinkPreviewPick.pick(prefs.linkPreviews, canFetch: actions?.linkPreviews != nil,
                                                       attached: entry.linkPreviews, body: entry.masked ?? body) {
                        LinkPreviewCard(pick: pick, loader: actions?.linkPreviews)
                    }
                    if !entry.reactions.isEmpty && entry.allowsActions {
                        ReactionsBar(reactions: entry.reactions) { _ in actions?.showReactions(entry) }
                    }
                    if let thread = entry.thread, thread.replies > 0, let actions, let openThread = actions.openThread {
                        ThreadSummaryBadge(thread: thread, roomId: actions.roomId, rootId: entry.eventId,
                                           alignment: alignRight ? .trailing : .leading) { openThread(entry) }
                    }
                }
                .frame(maxWidth: .infinity, alignment: alignRight ? .trailing : .leading)
                .padding(.trailing, WZ.Space.space5)
                if !entry.readBy.isEmpty, let roomId = actions?.roomId {
                    ReadReceiptsView(roomId: roomId, userIds: entry.readBy, readAt: entry.readAt)
                }
            }
        }
        .padding(.horizontal, WZ.Space.space6)
        .padding(.top, (entry.isGrouped || isCompact ? 1 : 6) * spacing)
        .padding(.bottom, (entry.isGrouped || isCompact ? 1 : 2) * spacing)
        .offset(x: replySwipesLeft ? -swipe : swipe)
        .background(alignment: replySwipesLeft ? .trailing : .leading) {
            if swipe > 8 {
                Image("ph-arrow-bend-up-left-regular")
                    .font(.system(size: WZ.SizeIcon.sm, weight: .semibold))
                    .foregroundStyle(swipe >= Self.replyThreshold ? theme.accent : theme.textMuted)
                    .frame(width: WZ.Space.space9, height: WZ.Space.space9)
                    .background(theme.fill, in: Circle())
                    .scaleEffect(min(swipe / Self.replyThreshold, 1))
                    .padding(replySwipesLeft ? .trailing : .leading, WZ.Space.space5)
            }
        }
        .gesture(swipeToReply)
        .sensoryFeedback(.impact(weight: .medium), trigger: swipe >= Self.replyThreshold)
    }

    private var isEmojiOnly: Bool {
        guard prefs.largeEmoji, case .message(let body, false, _) = entry.kind else { return false }
        guard let rich = entry.rich else { return MessageText.isEmojiOnly(body) }
        guard rich.count == 1, case .paragraph(let paragraph) = rich[0],
              paragraph.spans.contains(where: { $0.emoticon != nil }) else { return false }
        return paragraph.spans.allSatisfy {
            $0.emoticon != nil || $0.text.allSatisfy(\.isWhitespace) || MessageText.isEmojiOnly($0.text)
        }
    }

    private var onAccent: Bool {
        isClassic && entry.isOwn && (theme.colorScheme == .dark || theme.hasSolidOwnBubble)
    }

    private var textTheme: WizardTheme { isClassic && entry.isOwn ? theme.ownBubble : theme }

    @ViewBuilder
    private var forwardedFrame: some View {
        if entry.isForwarded && entry.allowsActions {
            HStack(spacing: WZ.Space.space4) {
                Capsule().fill(theme.accent).frame(width: WZ.Space.space1)
                VStack(alignment: .leading, spacing: WZ.Space.space1) {
                    Label {
                        Text(String(localized: "timeline.forwarded")).italic()
                    } icon: {
                        Image("ph-arrow-bend-up-right-regular")
                    }
                    .labelStyle(.titleAndIcon)
                    .font(.wizard(WZ.FontSize.sm * scale))
                    .foregroundStyle(theme.textMuted)
                    messageContent
                }
            }
            .fixedSize(horizontal: false, vertical: true)
        } else {
            messageContent
        }
    }

    @ViewBuilder
    private var messageContent: some View {
        if isText {
            textContent
                .environment(\.fillsMessageWidth, !isClassic)
                .font(.wizard(WZ.FontSize.lg * (isEmojiOnly ? 2.5 : 1) * scale))
                .lineSpacing(3 * scale)
                .tint(textTheme.linkColor)
                .padding(.horizontal, isClassic ? WZ.Space.space5 : 0)
                .padding(.vertical, isClassic ? WZ.Space.space4 : 0)
                .background {
                    if isClassic {
                        RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous)
                            .fill(entry.isOwn ? theme.msgMineBg : theme.msgOtherBg)
                    }
                }
        } else if framesMedia {
            mediaContent
                .tint(textTheme.linkColor)
                .padding(WZ.Space.space4)
                .background {
                    RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous)
                        .fill(entry.isOwn ? theme.msgMineBg : theme.msgOtherBg)
                }
        } else {
            mediaContent
        }
    }

    /// Media with a caption is one message, so in Classic it gets a bubble, as on web
    private var framesMedia: Bool {
        guard isClassic else { return false }
        return switch entry.kind {
        case .image(let media), .video(let media), .file(let media): media.caption != nil
        case .gallery(let caption, _): caption != nil
        default: false
        }
    }

    /// Only cards and captions take the bubble's colours: overlays on pictures keep the theme's
    private var cardTheme: WizardTheme { framesMedia ? textTheme : theme }

    private var swipeToReply: SwipeToReplyGesture {
        SwipeToReplyGesture(trailing: replySwipesLeft) { dx in
            guard actions?.canSendMessage == true, entry.canBeRepliedTo, entry.allowsActions, entry.itemKey != nil else { return }
            swipe = min(max(dx, 0) * 0.6, Self.replyThreshold + 20)
        } onEnd: {
            if swipe >= Self.replyThreshold { actions?.reply(entry) }
            withAnimation(.spring(duration: WZ.MotionDuration.slow)) { swipe = 0 }
        }
    }

    private var compactPrefix: Text {
        guard isCompact else { return Text(verbatim: "") }
        return Text(entry.timestamp.timeText(timeFormat))
            .font(.wizard(WZ.FontSize.xs * scale))
            .foregroundColor(theme.textMuted)
            + Text(verbatim: "  ")
            + theme.nameText(entry.senderName, style: theme.nameStyle(senderRole, mode: prefs.roleColors, userId: entry.colorId),
                             font: .wizard(WZ.FontSize.md * scale, .semibold), size: WZ.FontSize.md * scale)
            + (entry.personaAccountName.map {
                Text(verbatim: " ") + Text(L10n.plain("timeline.personaVia", $0))
                    .font(.wizard(WZ.FontSize.xs * scale))
                    .foregroundColor(theme.textMuted)
            } ?? Text(verbatim: ""))
            + Text(verbatim: "  ")
    }

    @ViewBuilder
    private var personaVia: some View {
        if let account = entry.personaAccountName {
            Text(L10n.plain("timeline.personaVia", account))
                .font(.wizard(WZ.FontSize.xs * scale))
                .foregroundStyle(theme.textMuted)
                .lineLimit(1)
                .onTapGesture { actions?.openProfile(entry.sender) }
                .allowsHitTesting(actions != nil)
                .accessibilityLabel(L10n.plain("timeline.personaViaLabel", entry.sender))
                .accessibilityAddTraits(.isButton)
        }
    }

    @ViewBuilder
    private var textContent: some View {
        switch entry.kind {
        case .message(_, let isEmote, let isNotice) where entry.rich != nil:
            VStack(alignment: .leading, spacing: WZ.Space.space3 * scale) {
                if isCompact { compactPrefix }
                RichBlocksView(blocks: (entry.rich ?? []).prefixed(isEmote ? "* \(entry.senderName) " : ""), style: RichStyle(
                    mentions: entry.mentions, revealSpoilers: spoilersRevealed || entry.masked == nil,
                    prettifyLinks: prefs.prettifyLinks, scale: scale, theme: textTheme,
                    roomName: actions?.roomName ?? { _, _ in nil },
                    emojiSize: WZ.FontSize.lg * (isEmojiOnly ? 2.5 : 1) * scale * 1.2, onAccent: onAccent))
                    .italic(isEmote)
                if entry.isEdited {
                    Text(String(localized: "timeline.edited"))
                        .font(.wizard(WZ.FontSize.xs * scale))
                        .foregroundStyle(textTheme.textMuted)
                        .onTapGesture { actions?.editHistory(entry) }
                }
            }
            .foregroundStyle(isNotice ? textTheme.textMuted : textTheme.textPrimary)
            .environment(\.openURL, OpenURLAction { url in
                if RoomLinks.permalink(url.absoluteString) != nil, let actions {
                    actions.openRoomLink(url.absoluteString)
                    return .handled
                }
                guard let userId = MessageText.mentionedUser(url) else { return .systemAction }
                actions?.openProfile(userId)
                return .handled
            })
            .spoilerCover(entry.masked, revealed: $spoilersRevealed)
        case .message(let body, let isEmote, let isNotice):
            (compactPrefix + MessageText.text(
                MessageText.withRoomPills(MessageText.withMentions(
                    MessageText.attributed(isEmote ? "* \(entry.senderName) \(body)" : body,
                                           prettifyLinks: prefs.prettifyLinks),
                    entry.mentions, theme: textTheme, onAccent: onAccent),
                    theme: textTheme, onAccent: onAccent, roomName: actions?.roomName ?? { _, _ in nil }))
                .foregroundColor(isNotice ? textTheme.textMuted : textTheme.textPrimary)
                .italic(isEmote)
             + Text(entry.isEdited ? editedLink : "")
                .font(.wizard(WZ.FontSize.xs * scale))
                .foregroundColor(textTheme.textMuted))
                .tracksLinks(body.contains("://"))
                .contentDirection(of: isEmote ? entry.senderName + body : body)
                .environment(\.openURL, OpenURLAction { url in
                    if url == Self.editedURL {
                        actions?.editHistory(entry)
                        return .handled
                    }
                    if RoomLinks.permalink(url.absoluteString) != nil, let actions {
                        actions.openRoomLink(url.absoluteString)
                        return .handled
                    }
                    guard let userId = MessageText.mentionedUser(url) else { return .systemAction }
                    actions?.openProfile(userId)
                    return .handled
                })
        case .redacted:
            tombstone(String(localized: "timeline.messageDeleted"), icon: "ph-trash-regular")
        case .undecryptable:
            tombstone(String(localized: "timeline.waitingForThisMessage"), icon: "ph-lock-regular")
        default:
            EmptyView()
        }
    }

    private func tombstone(_ text: String, icon: String) -> some View {
        (Text(Image(icon)).font(.system(size: 13 * scale)) + Text(verbatim: " ") + Text(text).italic())
            .font(.wizard(WZ.FontSize.sm * scale))
            .lineSpacing(3 * scale)
            .frame(minHeight: (WZ.FontSize.lg * 1.2 + 3) * scale)
            .foregroundStyle(textTheme.textMuted)
    }

    private func captionText(_ caption: String) -> some View {
        Group {
            if let rich = entry.rich {
                RichBlocksView(blocks: rich, style: RichStyle(
                    mentions: entry.mentions, revealSpoilers: spoilersRevealed || entry.masked == nil,
                    prettifyLinks: prefs.prettifyLinks, scale: scale, theme: textTheme,
                    roomName: actions?.roomName ?? { _, _ in nil },
                    emojiSize: WZ.FontSize.lg * scale * 1.2, onAccent: onAccent))
                    .spoilerCover(entry.masked, revealed: $spoilersRevealed)
            } else {
                MessageText.text(MessageText.withRoomPills(MessageText.withMentions(MessageText.attributed(caption, prettifyLinks: prefs.prettifyLinks),
                                                                        entry.mentions, theme: textTheme, onAccent: onAccent),
                                               theme: textTheme, onAccent: onAccent, roomName: actions?.roomName ?? { _, _ in nil }))
                    .tracksLinks(caption.contains("://"))
            }
        }
        .font(.wizard(WZ.FontSize.lg * scale))
        .foregroundStyle(textTheme.textPrimary)
        .tint(textTheme.linkColor)
        .environment(\.openURL, OpenURLAction { url in
            if RoomLinks.permalink(url.absoluteString) != nil, let actions {
                actions.openRoomLink(url.absoluteString)
                return .handled
            }
            guard let userId = MessageText.mentionedUser(url) else { return .systemAction }
            actions?.openProfile(userId)
            return .handled
        })
    }

    @ViewBuilder
    private var mediaContent: some View {
        switch entry.kind {
        case .image(let media):
            mediaStack(fitsMedia: framesMedia) {
                if entry.galleryItems.count >= 2 {
                    GalleryGridView(items: entry.galleryItems, isPrivateRoom: isPrivateRoom)
                } else {
                    ImageMessageView(media: media, entry: entry, isPrivateRoom: isPrivateRoom, spoiler: entry.mediaSpoiler)
                }
                if let caption = media.caption { captionText(caption) }
            }
        case .sticker(let media):
            ImageMessageView(media: media, isSticker: true, isPrivateRoom: isPrivateRoom)
        case .video(let media):
            mediaStack(fitsMedia: framesMedia) {
                VideoMessageView(media: media, entry: entry, spoiler: entry.mediaSpoiler)
                if let caption = media.caption { captionText(caption) }
            }
        case .audio(let media, let isVoice, let waveform):
            AudioMessageView(entry: entry, media: media, isVoice: isVoice, waveform: waveform)
        case .file(let media):
            VStack(alignment: .leading, spacing: WZ.Space.space2) {
                FileMessageView(media: media, upload: entry.upload).environment(\.theme, cardTheme)
                if let caption = media.caption { captionText(caption) }
            }
        case .location(_, let geoUri, let description):
            LocationMessageView(geoUri: geoUri, description: description)
        case .poll(let poll):
            PollMessageView(poll: poll, isOwn: entry.isOwn,
                            onVote: { actions?.vote($0, entry) }, onEnd: { actions?.endPoll(entry) })
        case .gallery(let caption, let items):
            let images = items.filter { if case .image = $0.kind { true } else { false } }
            mediaStack(fitsMedia: framesMedia && !images.isEmpty) {
                if images.count >= 2 {
                    GalleryGridView(items: images, isPrivateRoom: isPrivateRoom)
                        .overlay { UploadOverlay(upload: entry.upload) }
                } else if let image = images.first, case .image(let media) = image.kind {
                    ImageMessageView(media: media, entry: image, isPrivateRoom: isPrivateRoom, spoiler: image.mediaSpoiler)
                }
                ForEach(items.filter { if case .image = $0.kind { false } else { true } }) { item in
                    switch item.kind {
                    case .video(let media): VideoMessageView(media: media, entry: item, spoiler: item.mediaSpoiler)
                    case .audio(let media, let isVoice, let waveform): AudioMessageView(entry: item, media: media, isVoice: isVoice, waveform: waveform).environment(\.theme, cardTheme)
                    case .file(let media): FileMessageView(media: media).environment(\.theme, cardTheme)
                    default: EmptyView()
                    }
                }
                if let caption { captionText(caption) }
            }
        default:
            EmptyView()
        }
    }

    private func mediaStack(fitsMedia: Bool, @ViewBuilder content: () -> some View) -> some View {
        let layout = fitsMedia
            ? AnyLayout(MediaWidthStack(spacing: WZ.Space.space2))
            : AnyLayout(VStackLayout(alignment: .leading, spacing: WZ.Space.space2))
        return layout(content)
    }
}

private extension View {
    @ViewBuilder
    func spoilerCover(_ masked: String?, revealed: Binding<Bool>) -> some View {
        if let masked {
            onTapGesture { withAnimation { revealed.wrappedValue.toggle() } }
                .accessibilityElement(children: revealed.wrappedValue ? .contain : .ignore)
                .accessibilityLabel(revealed.wrappedValue ? "" : masked)
                .accessibilityHint(revealed.wrappedValue ? "" : String(localized: "timeline.containsASpoilerTap"))
                .accessibilityAction { revealed.wrappedValue.toggle() }
        } else {
            self
        }
    }
}

private struct MediaWidthStack: Layout {
    let spacing: CGFloat
    private let minCaptionWidth: CGFloat = 200

    private func width(_ proposal: ProposedViewSize, _ subviews: Subviews) -> CGFloat {
        guard let first = subviews.first else { return 0 }
        let media = first.sizeThatFits(proposal).width
        let caption = subviews.dropFirst().map { $0.sizeThatFits(.unspecified).width }.max() ?? 0
        return min(max(media, min(caption, minCaptionWidth)), proposal.width ?? .infinity)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout Void) -> CGSize {
        guard !subviews.isEmpty else { return .zero }
        let width = width(proposal, subviews)
        let heights = subviews.map { $0.sizeThatFits(ProposedViewSize(width: width, height: nil)).height }
        return CGSize(width: width, height: heights.reduce(0, +) + spacing * CGFloat(subviews.count - 1))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout Void) {
        var y = bounds.minY
        for subview in subviews {
            let size = ProposedViewSize(width: bounds.width, height: nil)
            subview.place(at: CGPoint(x: bounds.minX, y: y), proposal: size)
            y += subview.sizeThatFits(size).height + spacing
        }
    }
}

private extension EnvironmentValues {
    @Entry var messagePressed = false
}

private final class MenuPressRecognizer: UILongPressGestureRecognizer {
    var onPress: (Bool) -> Void = { _ in }
    private var start = CGPoint.zero

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        super.touchesBegan(touches, with: event)
        start = location(in: nil)
        let stopsScrolling = sequence(first: touches.first?.view, next: { $0?.superview }).contains { ($0 as? UIScrollView)?.isDecelerating == true }
        if !stopsScrolling { onPress(true) }
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
        super.touchesMoved(touches, with: event)
        let point = location(in: nil)
        if state == .possible, hypot(point.x - start.x, point.y - start.y) > 4 { onPress(false) }
    }

    override func reset() {
        super.reset()
        onPress(false)
    }
}

private struct MenuPressGesture: UIGestureRecognizerRepresentable {
    let onPress: (Bool) -> Void
    let action: (MessageMenuDrag) -> Void

    func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator() }

    func makeUIGestureRecognizer(context: Context) -> MenuPressRecognizer {
        let press = MenuPressRecognizer()
        press.onPress = onPress
        press.minimumPressDuration = 0.35
        press.delegate = context.coordinator
        return press
    }

    func handleUIGestureRecognizerAction(_ recognizer: MenuPressRecognizer, context: Context) {
        let coordinator = context.coordinator
        let point = recognizer.location(in: nil)
        switch recognizer.state {
        case .began:
            // Stop the timeline scrolling while the finger slides over the menu
            for pan in coordinator.pans.allObjects where pan.isEnabled {
                pan.isEnabled = false
                pan.isEnabled = true
            }
            let drag = MessageMenuDrag(start: point)
            coordinator.drag = drag
            action(drag)
        case .changed:
            coordinator.drag?.location = point
        case .ended:
            coordinator.drag?.location = point
            coordinator.drag?.released = true
            coordinator.drag = nil
        case .cancelled, .failed:
            coordinator.drag?.location = nil
            coordinator.drag?.released = true
            coordinator.drag = nil
        default:
            break
        }
    }

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        var drag: MessageMenuDrag?
        let pans = NSHashTable<UIGestureRecognizer>.weakObjects()

        func gestureRecognizer(_ recognizer: UIGestureRecognizer,
                               shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
            guard other is UIPanGestureRecognizer else { return false }
            pans.add(other)
            return true
        }
    }
}

/// Starts only on a clearly sideways drag towards the trailing or leading edge, so vertical drags always scroll
struct SwipeToReplyGesture: UIGestureRecognizerRepresentable {
    var trailing = false
    let onChange: (CGFloat) -> Void
    let onEnd: () -> Void

    func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator() }

    func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
        let pan = UIPanGestureRecognizer()
        pan.delegate = context.coordinator
        context.coordinator.trailing = trailing
        return pan
    }

    func updateUIGestureRecognizer(_ recognizer: UIPanGestureRecognizer, context: Context) {
        context.coordinator.trailing = trailing
    }

    func handleUIGestureRecognizerAction(_ recognizer: UIPanGestureRecognizer, context: Context) {
        let sign = Self.leadingSign(recognizer.view) * (trailing ? -1 : 1)
        switch recognizer.state {
        case .changed: onChange(recognizer.translation(in: recognizer.view).x * sign)
        case .ended, .cancelled, .failed: onEnd()
        default: break
        }
    }

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        var trailing = false

        func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
            guard let pan = recognizer as? UIPanGestureRecognizer else { return true }
            let velocity = pan.velocity(in: pan.view)
            let sign = SwipeToReplyGesture.leadingSign(pan.view) * (trailing ? -1 : 1)
            return velocity.x * sign > 0 && abs(velocity.x) > abs(velocity.y) * 1.6
        }
    }

    static func leadingSign(_ view: UIView?) -> CGFloat {
        view?.effectiveUserInterfaceLayoutDirection == .rightToLeft ? -1 : 1
    }
}

private final class FrameBox {
    var value = CGRect.zero
}

private struct MessageContextMenu: ViewModifier {
    let entry: ChatEntry
    let actions: MessageActions
    @State private var frame = FrameBox()
    @State private var tileFrames = GalleryTileFrames()
    @State private var linkFrames = LinkFrames()
    @State private var pressed = false

    func body(content: Content) -> some View {
        if entry.isContent && entry.allowsActions {
            content
                .environment(\.messagePressed, pressed)
                .environment(\.linkFrames, linkFrames)
                .environment(\.galleryTileFrames, entry.galleryItems.count >= 2 ? tileFrames : nil)
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
                .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { [frame] in frame.value = $0 }
                .gesture(MenuPressGesture { down in
                    // The delay keeps taps and scrolling from growing the message
                    withAnimation(.easeOut(duration: WZ.MotionDuration.normal).delay(down ? WZ.MotionDuration.normal : 0)) { pressed = down }
                } action: { [frame, tileFrames, linkFrames] drag in
                    withAnimation(.easeOut(duration: WZ.MotionDuration.normal)) { pressed = true }
                    let target = tileFrames.entry(at: drag.start, in: entry.galleryItems) ?? entry
                    actions.openMenu(target, frame.value, drag, linkFrames.link(at: drag.start))
                })
                .zIndex(pressed ? 1 : 0)
        } else {
            content
        }
    }
}

struct MessageActions {
    let reply: (ChatEntry) -> Void
    let react: (String, ChatEntry) -> Void
    var showReactions: (ChatEntry) -> Void = { _ in }
    let edit: (ChatEntry) -> Void
    let delete: (ChatEntry) -> Void
    let vote: (String, ChatEntry) -> Void
    let endPoll: (ChatEntry) -> Void
    let roomId: String
    let openProfile: (String) -> Void
    let jump: (String) -> Void
    var openRoomLink: (String) -> Void = { _ in }
    var roomName: (_ link: String, _ text: String) -> String? = { _, _ in nil }
    var pinnedIds: Set<String> = []
    var canPin = false
    var canRedactOthers = false
    var canSendMessage = true
    var canReact = true
    var canRedactOwn = true
    var togglePin: (ChatEntry) -> Void = { _ in }
    var report: (ChatEntry) -> Void = { _ in }
    var viewSource: (ChatEntry) -> Void = { _ in }
    var forward: ((ChatEntry) -> Void)?
    var editHistory: (ChatEntry) -> Void = { _ in }
    var selectText: (ChatEntry) -> Void = { _ in }
    var openThread: ((ChatEntry) -> Void)?
    /// Set only in unencrypted rooms (see `LinkPreviewLoader`).
    var linkPreviews: LinkPreviewLoader?
    var retry: () -> Void = {}
    var openMenu: (ChatEntry, CGRect, MessageMenuDrag, URL?) -> Void = { _, _, _, _ in }
}

enum MessageText {
    private static let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)

    private final class Cached {
        let value: AttributedString
        init(_ value: AttributedString) { self.value = value }
    }

    private static let cache = NSCache<NSString, Cached>()

    static func isEmojiOnly(_ text: String) -> Bool {
        var found = false
        for character in text where !character.isWhitespace {
            let scalars = character.unicodeScalars
            guard let first = scalars.first, first.properties.isEmoji,
                  first.properties.isEmojiPresentation || scalars.count > 1 else { return false }
            found = true
        }
        return found
    }

    static func attributed(_ text: String, prettifyLinks: Bool) -> AttributedString {
        let key = "\(prettifyLinks ? 1 : 0)\(text)" as NSString
        if let cached = cache.object(forKey: key) { return cached.value }
        let result = detectLinks(text, prettifyLinks: prettifyLinks)
        cache.setObject(Cached(result), forKey: key)
        return result
    }

    private static let fence = try? NSRegularExpression(pattern: "^ {0,3}(`{3,}|~{3,})(.*)$")
    private static let inlineCode = try? NSRegularExpression(pattern: "(?<!`)(`+)(?!`)[\\s\\S]*?[^`]\\1(?!`)")

    static func codeRanges(_ text: String) -> [NSRange] {
        var ranges: [NSRange] = []
        var offset = 0
        var open: (start: Int, marker: Character, length: Int)?
        for line in text.components(separatedBy: "\n") {
            let ns = line as NSString
            let groups = fence?.firstMatch(in: line, range: NSRange(location: 0, length: ns.length))
                .map { (ns.substring(with: $0.range(at: 1)), ns.substring(with: $0.range(at: 2))) }
            if let current = open {
                if case let (marker, info)? = groups, marker.first == current.marker, marker.count >= current.length,
                   info.trimmingCharacters(in: .whitespaces).isEmpty {
                    ranges.append(NSRange(location: current.start, length: offset + ns.length - current.start))
                    open = nil
                }
            } else if case let (marker, info)? = groups, let first = marker.first, !(first == "`" && info.contains("`")) {
                open = (offset, first, marker.count)
            }
            offset += ns.length + 1
        }
        let unfenced = NSMutableString(string: text)
        if let current = open {
            ranges.append(NSRange(location: current.start, length: unfenced.length - current.start))
        }
        for range in ranges {
            unfenced.replaceCharacters(in: range, with: String(repeating: " ", count: range.length))
        }
        let inline = inlineCode?.matches(in: unfenced as String, range: NSRange(location: 0, length: unfenced.length)) ?? []
        return ranges + inline.map(\.range)
    }

    static func webLinks(in text: String, skipping code: [NSRange]? = nil) -> [(range: NSRange, url: URL)] {
        guard let detector else { return [] }
        let ns = text as NSString
        let visible = NSMutableString(string: text)
        for range in code ?? codeRanges(text) {
            visible.replaceCharacters(in: range, with: String(repeating: " ", count: range.length))
        }
        return detector.matches(in: visible as String, range: NSRange(location: 0, length: visible.length)).compactMap { match in
            guard let url = match.url else { return nil }
            if ["http", "https"].contains(url.scheme?.lowercased() ?? ""),
               ns.substring(with: match.range).range(of: "^https?://", options: [.regularExpression, .caseInsensitive]) == nil {
                return nil
            }
            return (match.range, url)
        }
    }

    private static func detectLinks(_ text: String, prettifyLinks: Bool) -> AttributedString {
        let ns = text as NSString
        var result = AttributedString()
        var cursor = 0
        let all = NSRange(location: 0, length: ns.length)
        let code = codeRanges(text)
        let uris = (RoomLinks.matrixURIPattern?.matches(in: text, range: all) ?? []).compactMap { match -> (NSRange, URL)? in
            guard !code.contains(where: { NSIntersectionRange($0, match.range).length > 0 }),
                  let link = RoomLinks.matrixTo(ns.substring(with: match.range)),
                  let url = URL(string: link) ?? URL(string: link.replacingOccurrences(of: "#/#", with: "#/%23")) else { return nil }
            return (match.range, url)
        }
        let detected = webLinks(in: text, skipping: code).compactMap { match -> (NSRange, URL)? in
            uris.contains(where: { NSIntersectionRange($0.0, match.range).length > 0 }) ? nil : match
        }
        for match in (uris + detected).sorted(by: { $0.0.location < $1.0.location }).map({ (range: $0.0, url: $0.1) }) {
            let url = match.url
            if match.range.location > cursor {
                result += AttributedString(ns.substring(with: NSRange(location: cursor, length: match.range.location - cursor)))
            }
            let original = ns.substring(with: match.range)
            var link = AttributedString(prettifyLinks ? linkLabel(text: url.absoluteString, link: url.absoluteString) ?? original : original)
            link.link = url
            result += link
            cursor = match.range.location + match.range.length
        }
        if cursor < ns.length {
            result += AttributedString(ns.substring(from: cursor))
        }
        return result
    }

    static func roomPill(_ label: String, link: String, theme: WizardTheme, onAccent: Bool) -> AttributedString {
        var pill = AttributedString(label.replacingOccurrences(of: " ", with: "\u{00A0}"))
        let color = onAccent ? theme.onBubblePill : theme.accent
        pill.foregroundColor = color
        pill.backgroundColor = color.opacity(0.18)
        pill.inlinePresentationIntent = .stronglyEmphasized
        pill.link = URL(string: link) ?? URL(string: link.replacingOccurrences(of: "#/#", with: "#/%23"))
        return pill
    }

    static func withRoomPills(_ text: AttributedString, theme: WizardTheme, onAccent: Bool = false,
                              roomName: (_ link: String, _ text: String) -> String?) -> AttributedString {
        guard text.runs.contains(where: { $0.link.map { RoomLinks.permalink($0.absoluteString) != nil || mentionedUser($0) != nil } ?? false }) else {
            return text
        }
        var result = AttributedString()
        for run in text.runs {
            let slice = AttributedString(text[run.range])
            if let url = run.link, let userId = mentionedUser(url), RoomLinks.isBare(url.absoluteString, text: String(slice.characters)) {
                result += roomPill(userId, link: url.absoluteString, theme: theme, onAccent: onAccent)
                continue
            }
            guard let link = run.link?.absoluteString,
                  let label = RoomLinks.pillLabel(link, text: String(slice.characters),
                                                  name: roomName(link, String(slice.characters))) else {
                result += slice
                continue
            }
            result += roomPill(label, link: link, theme: theme, onAccent: onAccent)
        }
        return result
    }

    /// Mention pills: accent for others, the mention colour for you and whole-room mentions
    static func withMentions(_ text: AttributedString, _ mentions: [MessageMention], theme: WizardTheme,
                             onAccent: Bool = false) -> AttributedString {
        var text = text
        var cursor = text.startIndex
        for mention in mentions {
            guard let range = text[cursor...].range(of: mention.label) else { continue }
            let color = mention.isOwn ? theme.danger : onAccent ? theme.onBubblePill : theme.accent
            text[range].foregroundColor = color
            text[range].backgroundColor = color.opacity(0.18)
            text[range].inlinePresentationIntent = .stronglyEmphasized
            text[range].link = URL(string: "https://matrix.to/#/\(mention.userId)")
            cursor = range.upperBound
        }
        let plain = String(text.characters)
        for match in plain.matches(of: RoomMention.pattern) {
            let token = match.output.1
            let start = plain.distance(from: plain.startIndex, to: token.startIndex)
            let lower = text.characters.index(text.startIndex, offsetBy: start)
            let upper = text.characters.index(lower, offsetBy: token.count)
            let isCode = text[lower..<upper].runs.contains { $0.inlinePresentationIntent?.contains(.code) == true }
            guard text[lower..<upper].link == nil, !isCode else { continue }
            text[lower..<upper].foregroundColor = theme.danger
            text[lower..<upper].backgroundColor = theme.danger.opacity(0.16)
            text[lower..<upper].inlinePresentationIntent = .stronglyEmphasized
        }
        return text
    }

    static func mentionedUser(_ url: URL) -> String? {
        guard url.host() == "matrix.to", let fragment = url.fragment(), fragment.hasPrefix("/@") else { return nil }
        return String(fragment.dropFirst())
    }
}

/// What a formatted message's text needs besides its blocks
struct RichStyle {
    let mentions: [MessageMention]
    let revealSpoilers: Bool
    let prettifyLinks: Bool
    let scale: CGFloat
    let theme: WizardTheme
    var roomName: (_ link: String, _ text: String) -> String? = { _, _ in nil }
    var emojiSize: CGFloat = 20
    var onAccent = false
}

extension RichBlock {
    var plainText: String {
        switch self {
        case .paragraph(let paragraph): paragraph.spans.map(\.text).joined()
        case .heading(let heading): heading.spans.map(\.text).joined()
        case .quote(let quote): quote.blocks.map(\.plainText).joined(separator: "\n")
        case .itemList(let list): list.items.flatMap { $0 }.map(\.plainText).joined(separator: "\n")
        case .code(let code): code.text
        case .rule: ""
        }
    }
}

extension [RichBlock] {
    func prefixed(_ prefix: String) -> [RichBlock] {
        guard !prefix.isEmpty else { return self }
        let span = RichSpan(text: prefix, bold: false, italic: false, strike: false, underline: false, code: false, spoiler: false)
        guard case .paragraph(let paragraph) = first else { return [.paragraph(.init(spans: [span]))] + self }
        return [.paragraph(.init(spans: [span] + paragraph.spans))] + dropFirst()
    }
}

/// A formatted message as the web shows it: paragraphs, headings, quotes, lists and code blocks
struct RichBlocksView: View {
    let blocks: [RichBlock]
    let style: RichStyle
    var alignment: HorizontalAlignment = .leading

    var body: some View {
        VStack(alignment: alignment, spacing: WZ.Space.space3 * style.scale) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
                RichBlockView(block: block, style: style)
            }
        }
    }
}

private struct RichBlockView: View {
    let block: RichBlock
    let style: RichStyle

    private var theme: WizardTheme { style.theme }

    var body: some View {
        switch block {
        case .paragraph(let paragraph):
            RichText(spans: paragraph.spans, style: style)
                .fixedSize(horizontal: false, vertical: true)
                .contentDirection(of: block.plainText)
        case .heading(let heading):
            RichText(spans: heading.spans, style: style)
                .font(.wizard((heading.level <= 1 ? WZ.FontSize.xxl : heading.level == 2 ? WZ.FontSize.xl : WZ.FontSize.lg)
                              * style.scale, .bold))
                .fixedSize(horizontal: false, vertical: true)
                .contentDirection(of: block.plainText)
        case .quote(let quote):
            HStack(alignment: .top, spacing: WZ.Space.space4) {
                RoundedRectangle(cornerRadius: WZ.Radius.xs).fill(theme.border).frame(width: WZ.Space.space1)
                AnyView(RichBlocksView(blocks: quote.blocks, style: style))
                    .foregroundStyle(theme.textSecondary)
            }
            .fixedSize(horizontal: false, vertical: true)
            .contentDirection(of: block.plainText)
        case .itemList(let list):
            VStack(alignment: .leading, spacing: WZ.Space.space2 * style.scale) {
                ForEach(Array(list.items.enumerated()), id: \.offset) { index, item in
                    HStack(alignment: .firstTextBaseline, spacing: WZ.Space.space3) {
                        Text(list.ordered ? "\(Int(list.start) + index)." : "•")
                            .monospacedDigit()
                            .foregroundStyle(theme.textMuted)
                        AnyView(RichBlocksView(blocks: item, style: style))
                    }
                }
            }
            .contentDirection(of: block.plainText)
        case .code(let code):
            ScrollView(.horizontal, showsIndicators: false) {
                Text(code.text)
                    .font(.system(size: WZ.FontSize.md * style.scale, design: .monospaced))
                    .textSelection(.enabled)
                    .padding(WZ.Space.space4)
            }
            .background(theme.fill, in: RoundedRectangle(cornerRadius: WZ.Radius.md, style: .continuous))
        case .rule:
            Rectangle().fill(theme.border).frame(height: WZ.BorderWidth.thin)
        }
    }
}

struct EmojiText: View {
    let text: String
    let emotes: [String: String]
    let size: CGFloat
    @Environment(\.theme) private var theme

    var body: some View {
        if emotes.isEmpty {
            Text(text)
        } else {
            RichText(spans: InlineEmoji.spans(text, emotes: emotes),
                     style: RichStyle(mentions: [], revealSpoilers: true, prettifyLinks: false, scale: 1, theme: theme,
                                      emojiSize: size))
        }
    }
}

struct RichText: View {
    let spans: [RichSpan]
    let style: RichStyle
    @Environment(\.mediaLoader) private var mediaLoader
    @Environment(\.displayScale) private var displayScale
    @EnvironmentObject private var prefs: AppPreferences
    @State private var images: [String: UIImage] = [:]

    private var hasLinks: Bool {
        spans.contains { $0.link != nil || $0.text.contains("://") }
    }

    private var urls: [String] {
        var seen = Set<String>()
        return spans.compactMap(\.emoticon).filter { seen.insert($0).inserted }
    }

    var body: some View {
        content.boxesInlineCode(spans.contains(where: \.code), fill: style.theme.codeFill, border: style.theme.codeBorder)
    }

    @ViewBuilder
    private var content: some View {
        if urls.isEmpty {
            MessageText.text(MessageText.rich(spans, style: style)).tracksLinks(hasLinks)
        } else {
            Group {
                if prefs.autoplayGifs, images.values.contains(where: { $0.images != nil }) {
                    TimelineView(.animation(minimumInterval: 1 / 20)) { context in
                        text(at: context.date.timeIntervalSinceReferenceDate)
                    }
                } else {
                    text(at: nil)
                }
            }
            .tracksLinks(hasLinks)
            .task(id: "\(urls)|\(style.emojiSize)|\(prefs.autoplayGifs)") { await load() }
        }
    }

    private func text(at time: TimeInterval?) -> Text {
        var result = Text(verbatim: "")
        var run: [RichSpan] = []
        func flush() {
            if !run.isEmpty { result = result + MessageText.text(MessageText.rich(run, style: style)) }
            run = []
        }
        for span in spans {
            guard let url = span.emoticon else { run.append(span); continue }
            flush()
            if span.spoiler && !style.revealSpoilers {
                var hidden = AttributedString(span.text)
                hidden.foregroundColor = style.theme.textMuted
                hidden.backgroundColor = style.theme.textMuted
                result = result + Text(hidden)
            } else if let image = images[url] {
                result = result + Text(Image(uiImage: frame(of: image, at: time)))
                    .baselineOffset(-style.emojiSize * 0.2)
                    .accessibilityLabel(span.text)
            } else {
                result = result + Text(span.text).foregroundColor(style.theme.textMuted)
            }
        }
        flush()
        return result
    }

    private func frame(of image: UIImage, at time: TimeInterval?) -> UIImage {
        guard let frames = image.images, !frames.isEmpty else { return image }
        guard let time, image.duration > 0 else { return frames[0] }
        let index = Int(time.truncatingRemainder(dividingBy: image.duration) / image.duration * Double(frames.count))
        return frames[min(index, frames.count - 1)]
    }

    private func load() async {
        guard let mediaLoader else { return }
        let size = style.emojiSize
        let animated = prefs.autoplayGifs
        for url in urls {
            let key = "\(url)|\(size)|\(animated)|\(displayScale)"
            if let cached = InlineEmoji.cache.object(forKey: key as NSString) {
                images[url] = cached
                continue
            }
            let source: MediaSource = .object(["url": .string(url)])
            guard let loaded = await mediaLoader.image(for: source, thumbnailSize: 96, animated: animated) else { continue }
            let scaled = InlineEmoji.scaled(loaded, height: size, scale: displayScale)
            InlineEmoji.cache.setObject(scaled, forKey: key as NSString)
            images[url] = scaled
        }
    }
}

@MainActor
enum InlineEmoji {
    static func spans(_ text: String, emotes: [String: String]) -> [RichSpan] {
        func span(_ text: Substring, _ emoticon: String? = nil) -> RichSpan {
            RichSpan(text: String(text), bold: false, italic: false, strike: false, underline: false, code: false,
                     spoiler: false, emoticon: emoticon)
        }
        var result: [RichSpan] = []
        var plainStart = text.startIndex
        var searchFrom = text.startIndex
        while let match = text[searchFrom...].firstMatch(of: /:[^\s:]+:/) {
            guard let url = emotes[String(match.output)] else {
                searchFrom = text.index(before: match.range.upperBound)
                continue
            }
            if match.range.lowerBound > plainStart { result.append(span(text[plainStart..<match.range.lowerBound])) }
            result.append(span(match.output, url))
            plainStart = match.range.upperBound
            searchFrom = plainStart
        }
        if plainStart < text.endIndex { result.append(span(text[plainStart...])) }
        return result
    }

    static let cache = NSCache<NSString, UIImage>()

    static func scaled(_ image: UIImage, height: CGFloat, scale: CGFloat) -> UIImage {
        let frames = image.images ?? [image]
        guard let first = frames.first, first.size.height > 0 else { return image }
        let size = CGSize(width: min(first.size.width / first.size.height * height, height * 3), height: height)
        let format = UIGraphicsImageRendererFormat()
        format.scale = scale
        let renderer = UIGraphicsImageRenderer(size: size, format: format)
        let drawn = frames.map { frame in
            renderer.image { _ in frame.draw(in: CGRect(origin: .zero, size: size)) }
        }
        if image.images != nil {
            return UIImage.animatedImage(with: drawn, duration: image.duration) ?? drawn[0]
        }
        return drawn[0]
    }
}

extension MessageText {
    /// Styled runs as one attributed string: bold, italic, strikethrough, code, links, mention
    /// pills and hidden spoilers
    static func rich(_ spans: [RichSpan], style: RichStyle) -> AttributedString {
        let theme = style.theme
        var result = AttributedString()
        for span in spans {
            let pretty = style.prettifyLinks && span.mention == nil
                ? span.link.flatMap { RoomLinks.permalink($0) == nil ? linkLabel(text: span.text, link: $0) : nil }
                : nil
            var part = span.link == nil && span.mention == nil && !span.code
                ? attributed(span.text, prettifyLinks: style.prettifyLinks)
                : AttributedString(pretty ?? span.text)
            if span.code {
                var padding = AttributedString("\u{202F}")
                padding.font = .system(size: 7 * style.scale)
                part = padding + part + padding
            }
            var intent: InlinePresentationIntent = []
            if span.bold { intent.insert(.stronglyEmphasized) }
            if span.italic { intent.insert(.emphasized) }
            if span.code { intent.insert(.code) }
            if !intent.isEmpty { part.inlinePresentationIntent = intent }
            if span.strike { part.strikethroughStyle = .single }
            if span.underline { part.underlineStyle = .single }
            if let link = span.link, let url = URL(string: link) { part.link = url }
            if span.mention == nil, let link = span.link,
               let label = RoomLinks.pillLabel(link, text: span.text, name: style.roomName(link, span.text)) {
                part = roomPill(label, link: link, theme: theme, onAccent: style.onAccent)
            }
            if let userId = span.mention {
                let isOwn = style.mentions.contains { $0.userId == userId && $0.isOwn }
                let color = isOwn ? theme.danger : style.onAccent ? theme.onBubblePill : theme.accent
                part = AttributedString(span.text.replacingOccurrences(of: " ", with: "\u{00A0}"))
                part.foregroundColor = color
                part.backgroundColor = color.opacity(0.18)
                part.inlinePresentationIntent = .stronglyEmphasized
                part.link = URL(string: "https://matrix.to/#/\(userId)")
            }
            if span.spoiler && !style.revealSpoilers {
                part = AttributedString(coverable(span.text))
                part.foregroundColor = theme.textMuted
                part.backgroundColor = theme.textMuted
            }
            result += part
        }
        return withMentions(result, [], theme: theme, onAccent: style.onAccent)
    }

    // Emoji ignore the text colour and "@room" would become a pill, so both would show through
    private static func coverable(_ text: String) -> String {
        String(text.map { character in
            if character == "@" { return "a" }
            let isEmoji = character.unicodeScalars.contains { !$0.isASCII && ($0.properties.isEmoji || $0.value == 0xFE0F) }
            return isEmoji ? "M" : character
        })
    }
}

private struct ComposerBlocked: View {
    @Environment(\.theme) private var theme

    var body: some View {
        HStack(spacing: WZ.Space.space4) {
            Image("ph-prohibit-regular")
                .font(.system(size: WZ.SizeIcon.md))
            Text(String(localized: "composer.noPermission"))
                .font(.wizard(WZ.FontSize.md))
            Spacer(minLength: WZ.Space.space0)
        }
        .foregroundStyle(theme.textMuted)
        .padding(.horizontal, WZ.Space.space5)
        .padding(.vertical, WZ.Space.space3)
        .frame(minHeight: WZ.Size.composerMin)
        .background(theme.bgTertiary, in: RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous))
        .padding(.horizontal, WZ.Space.space4)
        .padding(.bottom, WZ.Space.space4)
        .padding(.top, WZ.Space.space2)
        .accessibilityElement(children: .combine)
    }
}

private struct TombstoneBar: View {
    let roomId: String
    let replacementRoom: String
    let client: WizardClient

    @EnvironmentObject private var notifier: MessageNotifier
    @Environment(\.theme) private var theme
    @State private var joined = false
    @State private var busy = false

    var body: some View {
        HStack(spacing: WZ.Space.space4) {
            Image("ph-arrow-up-regular")
                .font(.system(size: WZ.SizeIcon.md))
                .foregroundStyle(theme.textMuted)
            Text(String(localized: "timeline.roomUpgraded"))
                .font(.wizard(WZ.FontSize.sm))
                .foregroundStyle(theme.textPrimary)
            Spacer(minLength: WZ.Space.space0)
            Button {
                Task { await open() }
            } label: {
                if busy {
                    ProgressView().controlSize(.small)
                } else {
                    Text(String(localized: joined ? "timeline.viewNewRoom" : "common.join"))
                }
            }
            .font(.wizard(WZ.FontSize.sm, .semibold))
            .foregroundStyle(theme.control)
            .disabled(busy)
        }
        .padding(WZ.Space.space4)
        .background(theme.bgTertiary, in: RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
        .padding(.horizontal, WZ.Space.space5)
        .padding(.bottom, WZ.Space.space2)
        .task(id: replacementRoom) {
            joined = (try? await client.roomDetails(roomId: replacementRoom)) != nil
        }
    }

    private func open() async {
        busy = true
        defer { busy = false }
        do {
            let newRoom = try await client.joinUpgradedRoom(roomId: roomId)
            openRoom(newRoom, notifier: notifier)
        } catch {
            CopyToast.shared.show(error.localizedDescription)
        }
    }
}

private struct OfflineStatus: View {
    @Environment(\.theme) private var theme

    var body: some View {
        HStack(spacing: WZ.Space.space3) {
            ProgressView().controlSize(.mini).tint(theme.warningColor)
            Text(String(localized: "banner.offline"))
                .font(.wizard(WZ.FontSize.sm, .medium))
                .foregroundStyle(theme.warningColor)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, WZ.Space.space8)
        .accessibilityElement(children: .combine)
    }
}

private struct TypingIndicator: View {
    let names: [String]
    let ids: [String]
    let roomId: String
    @EnvironmentObject private var prefs: AppPreferences
    @EnvironmentObject private var roles: RoleStore
    @Environment(\.theme) private var theme

    var body: some View {
        let styles = ids.map { theme.nameStyle(roles.role(of: $0, in: roomId), mode: prefs.roleColors, userId: $0) }
        Text(withNameStyles(AttributedString(text), Array(zip(names, styles)), size: WZ.FontSize.sm))
            .font(.wizard(WZ.FontSize.sm, .medium))
            .foregroundStyle(theme.textMuted)
            .lineLimit(1)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, WZ.Space.space8)
    }

    private var text: String {
        switch names.count {
        case 1: return L10n.format("room.header.typing_one", "\(names[0])")
        case 2: return L10n.format("timeline.twoTyping", "\(names[0])", "\(names[1])")
        default: return String(localized: "timeline.typingMany")
        }
    }
}

private struct BlurredBar: View {
    @Environment(\.theme) private var theme

    var body: some View {
        VariableBlur(radius: 2)
            .mask {
                LinearGradient(stops: [.init(color: .black, location: 0.7),
                                       .init(color: .black.opacity(0), location: 0.95)],
                               startPoint: .top, endPoint: .bottom)
            }
            .overlay {
                LinearGradient(stops: [.init(color: theme.bgSecondary.opacity(0.35), location: 0),
                                       .init(color: theme.bgSecondary.opacity(0.15), location: 0.5),
                                       .init(color: theme.bgSecondary.opacity(0), location: 0.9)],
                               startPoint: .top, endPoint: .bottom)
            }
            .padding(.bottom, -WZ.Size.touchTarget)
    }
}

private struct VariableBlur: UIViewRepresentable {
    let radius: CGFloat

    final class BlurView: UIVisualEffectView {
        var radius: CGFloat = 0
        private var filter: NSObject?

        override func layoutSubviews() {
            super.layoutSubviews()
            apply()
        }

        override func traitCollectionDidChange(_ previous: UITraitCollection?) {
            super.traitCollectionDidChange(previous)
            apply()
        }

        func apply() {
            for view in subviews where String(describing: type(of: view)).contains("VisualEffectSubview") {
                view.isHidden = true
            }
            guard let backdrop = subviews.first(where: { String(describing: type(of: $0)).contains("Backdrop") }) else { return }
            if filter == nil {
                guard let type = NSClassFromString("CAFilter") as? NSObject.Type,
                      let made = type.perform(NSSelectorFromString("filterWithType:"), with: "variableBlur")?
                          .takeUnretainedValue() as? NSObject else { return }
                made.setValue(Self.mask, forKey: "inputMaskImage")
                made.setValue(true, forKey: "inputNormalizeEdges")
                filter = made
            }
            guard let filter else { return }
            filter.setValue(radius, forKey: "inputRadius")
            if (backdrop.layer.filters?.first as AnyObject?) !== filter || backdrop.layer.filters?.count != 1 {
                backdrop.layer.filters = [filter]
            }
        }

        static let mask: CGImage? = {
            let height: CGFloat = 256
            let gradient = CIFilter.smoothLinearGradient()
            gradient.color0 = CIColor.black
            gradient.color1 = CIColor.clear
            gradient.point0 = CGPoint(x: 0, y: height * 0.4)
            gradient.point1 = CGPoint(x: 0, y: height * 0.1)
            guard let image = gradient.outputImage else { return nil }
            return CIContext().createCGImage(image, from: CGRect(x: 0, y: 0, width: 16, height: height))
        }()
    }

    func makeUIView(context: Context) -> BlurView {
        let view = BlurView(effect: UIBlurEffect(style: .regular))
        view.radius = radius
        return view
    }

    func updateUIView(_ view: BlurView, context: Context) {
        view.radius = radius
        view.apply()
    }
}

extension View {
    @ViewBuilder
    func hidingScrollEdgeEffects() -> some View {
        if #available(iOS 26, *) {
            scrollEdgeEffectHidden(true, for: .all)
        } else {
            self
        }
    }

    func flippedVertically() -> some View { scaleEffect(x: 1, y: -1, anchor: .center) }

    func fillingWindow() -> some View { GeometryReader { _ in self }.ignoresSafeArea(edges: .vertical) }
}

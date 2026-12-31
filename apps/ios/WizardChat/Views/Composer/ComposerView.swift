import WizardChatCore
import PhotosUI
import ImageIO
import SwiftUI
import UniformTypeIdentifiers

struct ComposerView: View {
    @ObservedObject var timeline: TimelineModel
    let room: RoomSummary
    @Binding var replyTo: ChatEntry?
    @Binding var editing: ChatEntry?
    var threadRoot: String?
    let onTyping: (Bool) -> Void

    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var prefs: AppPreferences
    @EnvironmentObject private var roles: RoleStore
    @EnvironmentObject private var recentEmoji: RecentEmoji
    @EnvironmentObject private var gifFavourites: GifFavourites
    @Environment(\.theme) private var theme
    @Environment(\.mediaLoader) private var mediaLoader
    @Environment(\.displayScale) private var displayScale
    @Environment(\.colorScheme) private var colorScheme

    @State private var draft = ""
    @State private var shownLink: String?
    @State private var removedLink: String?
    @State private var selection = NSRange(location: 0, length: 0)
    @State private var formatting = false
    @State private var attachments: [PendingAttachment] = []
    @StateObject private var packStore = PacksStore()
    private var packs: [ImagePack] { packStore.packs }
    @State private var usedEmotes: [String: PackImage] = [:]
    @State private var emoteImages: [String: UIImage] = [:]
    @State private var mentions: [String: String] = [:]
    @State private var roomLinks: [String: String] = [:]
    @State private var members: [Member] = []
    @State private var pickerTab: MediaPicker.Tab?
    @State private var pickerSearching = false
    @State private var pickerKeyboard = PickerKeyboard()
    @Environment(PickerLift.self) private var sharedLift: PickerLift?
    @AppStorage("composer.pickerTab") private var lastPickerTab = MediaPicker.Tab.stickers
    @AppStorage("composer.keyboardHeight") private var keyboardHeight: Double = 0
    @State private var showPhotos = false
    @State private var photoItems: [PhotosPickerItem] = []
    @State private var showCamera = false
    @State private var showFiles = false
    @State private var showPoll = false
    @State private var showPacks = false
    @State private var showGalleryNote = false
    @State private var showLocation = false
    @State private var confirmingLeave = false
    @StateObject private var recorder = VoiceRecorder()
    @State private var sent = 0
    @State private var focused = false

    private var trimmed: String { draft.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var attachesLinkPreviews: Bool {
        editing == nil && LinkPreviewPick.attaches(prefs.linkPreviews, isEncrypted: room.isEncrypted)
    }
    private var typedLink: String? {
        attachesLinkPreviews && attachments.isEmpty ? MessageText.firstTypedLink(in: draft) : nil
    }
    private var canSend: Bool { (!trimmed.isEmpty || !attachments.isEmpty || editing?.editableMedia != nil) && preparing == 0 }
    private var nothingToSend: Bool { editing == nil && trimmed.isEmpty && attachments.isEmpty && preparing == 0 }
    @State private var preparing = 0
    private var isRecording: Bool { [.recording, .recorded].contains(recorder.state) }

    var body: some View {
        composer
        .modifier(PickerLiftOffset(lift: pickerKeyboard.lift))
        // Searching needs the keyboard, so the picker opens full height and the keyboard covers its bottom
        .sheet(isPresented: Binding(get: { pickerSearching }, set: { if !$0 { setSearching(false) } })) {
            if let pickerTab {
                pickerContent(pickerTab, searching: true)
                    .padding(.top, WZ.Space.space6)
                    .ignoresSafeArea(.keyboard, edges: .bottom)
                    .presentationDetents([.large])
                    .presentationDragIndicator(.visible)
                    .presentationBackground(theme.bgSecondary)
            }
        }
    }

    private func panel(_ tab: MediaPicker.Tab) -> some View {
        let shape = UnevenRoundedRectangle(topLeadingRadius: WZ.Space.space9, topTrailingRadius: WZ.Space.space9, style: .continuous)
        return pickerContent(tab, searching: false)
            .safeAreaInset(edge: .top, spacing: WZ.Space.space0) { grabber }
            .safeAreaPadding(.bottom, pickerKeyboard.bottomInset)
            .clipShape(shape)
            .background { Rectangle().fill(.clear).floatingGlass(in: shape) }
    }

    private func pickerContent(_ tab: MediaPicker.Tab, searching: Bool) -> some View {
        MediaPickerPanel(tab: Binding(get: { tab }, set: { pickerTab = $0; lastPickerTab = $0 }),
                         searching: Binding(get: { searching }, set: setSearching),
                         store: packStore,
                         onEmoji: insertEmoji,
                         onSticker: { sticker in Task { await sendSticker(sticker) } },
                         onGif: sendGif,
                         onBackspace: deleteBackward,
                         onManage: { showPacks = true },
                         drag: panelDrag)
    }

    // Hosted in the keyboard's window, which doesn't share this view's environment or show the chat behind the glass
    private func keyboardPanel(_ tab: MediaPicker.Tab) -> AnyView {
        let shape = UnevenRoundedRectangle(topLeadingRadius: WZ.Space.space9, topTrailingRadius: WZ.Space.space9, style: .continuous)
        return AnyView(panel(tab)
            .background(theme.bgSecondary, in: shape)
            .environment(\.theme, theme)
            .environment(\.mediaLoader, mediaLoader)
            .environment(\.colorScheme, colorScheme)
            .environmentObject(session)
            .environmentObject(prefs)
            .environmentObject(roles)
            .environmentObject(recentEmoji)
            .environmentObject(gifFavourites))
    }

    private var grabber: some View {
        Capsule()
            .fill(theme.textMuted.opacity(0.5))
            .frame(width: WZ.Space.space10, height: WZ.Space.space2)
            .frame(maxWidth: .infinity)
            .padding(.top, WZ.Space.space4)
            .padding(.bottom, WZ.Space.space2)
            .contentShape(Rectangle())
            .gesture(panelDrag)
            .accessibilityElement()
            .accessibilityLabel(String(localized: "common.close"))
            .accessibilityAddTraits(.isButton)
            .accessibilityAction { closePicker() }
    }

    private var panelDrag: some Gesture {
        DragGesture(minimumDistance: WZ.Space.space4, coordinateSpace: .global)
            .onChanged { drag in
                if !pickerSearching { pickerKeyboard.dragChanged(drag.translation.height) }
            }
            .onEnded { drag in
                if !pickerSearching { pickerKeyboard.dragEnded(drag.predictedEndTranslation.height) }
            }
    }

    private var composer: some View {
        VStack(spacing: WZ.Space.space3) {
            if timeline.loadFailed {
                notice(String(localized: "timeline.loadFailed"), action: String(localized: "common.retry")) {
                    Task { await timeline.paginateBackwards() }
                }
            }
            if let error = timeline.sendError {
                notice(error)
                    .onTapGesture { timeline.sendError = nil }
                    .task(id: error) { try? await Task.sleep(for: .seconds(5)); timeline.sendError = nil }
            }
            if recorder.state == .denied || recorder.state == .failed {
                voiceNotice
                    .onTapGesture { recorder.state = .idle }
                    .task {
                        try? await Task.sleep(for: .seconds(5))
                        if !Task.isCancelled { recorder.state = .idle }
                    }
            }
            if isRecording {
                voiceRow
            } else {
                HStack(alignment: .bottom, spacing: WZ.Space.space4) {
                    if editing == nil { plusBubble }
                    VStack(spacing: WZ.Space.space0) {
                        if let replyTo { contextBar(icon: "ph-arrow-bend-up-left-regular",
                                                    title: replyTo.senderName, text: replyTo.replySummary,
                                                    emotes: replyTo.rich?.emoticons ?? [:],
                                                    name: (replyTo.senderName, theme.nameStyle(roles.role(of: replyTo.sender, in: room.id), mode: prefs.roleColors, userId: replyTo.colorId))) {
                            self.replyTo = nil
                        } }
                        if let editing { contextBar(icon: "ph-pencil-simple-regular", title: String(localized: "timeline.editing"), text: editing.summary,
                                                    emotes: editing.rich?.emoticons ?? [:]) {
                            self.editing = nil
                            draft = ""
                        } }
                        if let link = shownLink, link == typedLink, link != removedLink, let url = URL(string: link) {
                            LinkPreviewCard(pick: .fetch(url), loader: LinkPreviewLoader(client: timeline.client)) {
                                removedLink = link
                            }
                            .padding([.horizontal, .top], WZ.Space.space2)
                        }
                        if !attachments.isEmpty || preparing > 0 { attachmentTray }
                        if canBeGallery && showGalleryNote { galleryNote }
                        if editing == nil {
                            PersonaChip(client: timeline.client, roomId: room.id, text: trimmed)
                        }
                        if formatting || (focused && hasSelection) {
                            formatBar
                                .padding(.horizontal, WZ.Space.space4)
                                .padding(.top, WZ.Space.space2)
                                .transition(.opacity)
                        }
                        HStack(alignment: .bottom, spacing: WZ.Space.space0) {
                            inputField
                            if canBeGallery { galleryToggle }
                            panelToggle
                        }
                    }
                    .floatingGlass(in: RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous))
                    ZStack {
                        if nothingToSend { voiceBubble } else { sendBubble }
                    }
                }
            }
        }
        .overlay(alignment: .top) {
            if !suggestions.isEmpty {
                suggestionList
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.bottom, WZ.Space.space3)
                    .frame(height: 0, alignment: .bottom)
            }
        }
        .padding(.horizontal, WZ.Space.space4)
        .padding(.bottom, WZ.Space.space4)
        .padding(.top, WZ.Space.space2)
        .animation(.spring(duration: WZ.MotionDuration.slow), value: canSend)
        .animation(.spring(duration: WZ.MotionDuration.slow), value: nothingToSend)
        .animation(.easeOut(duration: WZ.MotionDuration.fast), value: formatting || (focused && hasSelection))
        .animation(.spring(duration: WZ.MotionDuration.slow), value: isRecording)
        // The picker opens as tall as the keyboard, so swapping them doesn't move the composer
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillChangeFrameNotification)) { note in
            guard pickerTab == nil, let frame = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect,
                  frame.height > 200, frame.minY < UIScreen.main.bounds.height else { return }
            keyboardHeight = frame.height
        }
        .onChange(of: focused) { _, isFocused in
            if !isFocused && !pickerSearching { pickerTab = nil }
        }
        .sensoryFeedback(.impact(weight: .light), trigger: sent)
        .background(AudioStopper { [recorder] in
            if [.recording, .recorded].contains(recorder.state) { recorder.cancel() }
        })
        .task { await packStore.load(session: session, roomId: room.id) }
        .task(id: typedLink) {
            if typedLink != nil { try? await Task.sleep(for: .milliseconds(600)) }
            if !Task.isCancelled { shownLink = typedLink }
        }
        .onAppear {
            if draft.isEmpty, editing == nil, let saved = UserDefaults.standard.string(forKey: draftKey) { draft = saved }
        }
        .onChange(of: draft) { _, text in
            guard editing == nil else { return }
            if text.isEmpty { UserDefaults.standard.removeObject(forKey: draftKey) }
            else { UserDefaults.standard.set(text, forKey: draftKey) }
        }
        .dropDestination(for: Data.self) { items, _ in
            for data in items { addData(data) }
            return !items.isEmpty
        }
        .task { members = await timeline.members() }
        .onChange(of: editing?.id) { _, _ in
            if let editing, let text = editing.editableText {
                usedEmotes = Self.emotes(in: editing.rich ?? [])
                mentions = Dictionary(editing.mentions.map { ($0.label, $0.userId) }, uniquingKeysWith: { first, _ in first })
                draft = usedEmotes.keys.reduce(text) { marked, code in
                    marked.replacingOccurrences(of: ":\(code):", with: Self.markedEmote(code))
                }
                focused = true
            }
        }
        .onChange(of: replyTo?.id) { _, id in if id != nil { focused = true } }
        .fullScreenCover(isPresented: $showCamera) {
            CameraPicker { result in
                showCamera = false
                switch result {
                case .photo(let image): if let data = image.jpegData(compressionQuality: 0.9) { addData(data, ext: "jpg") }
                case .video(let url): addCapturedVideo(url)
                case nil: break
                }
            }
            .ignoresSafeArea()
        }
        .photosPicker(isPresented: $showPhotos, selection: $photoItems, maxSelectionCount: 10,
                      matching: .any(of: [.images, .videos]))
        .onChange(of: photoItems) { _, items in
            guard !items.isEmpty else { return }
            preparing += items.count
            Task { await addPhotos(items) }
        }
        .fileImporter(isPresented: $showFiles, allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
            if case .success(let urls) = result { addFiles(urls) }
        }
        .sheet(isPresented: $showPacks, onDismiss: { Task { await packStore.load(session: session, roomId: room.id) } }) {
            NavigationStack {
                RoomPacksView(roomId: room.id)
                    .toolbar {
                        ToolbarItem(placement: .confirmationAction) { Button(String(localized: "common.done")) { showPacks = false } }
                    }
            }
        }
        .sheet(isPresented: $showPoll) {
            PollCreatorSheet { question, answers, disclosed in
                await timeline.createPoll(question: question, answers: answers, disclosed: disclosed)
            }
        }
        .sheet(isPresented: $showLocation) {
            LocationShareSheet { lat, lon, note in
                await timeline.sendLocation(latitude: lat, longitude: lon, description: note,
                                            replyTo: replyTo?.eventId)
                replyTo = nil
            }
        }
        .confirmationDialog(L10n.format("room.info.leaveConfirm", "\(room.displayName)"), isPresented: $confirmingLeave, titleVisibility: .visible) {
            Button(String(localized: "common.leave"), role: .destructive) {
                Task {
                    do {
                        try await timeline.client.leave(roomId: room.id)
                    } catch {
                        timeline.sendError = readableError(error)
                    }
                }
            }
        }
    }

    private var pickerHeight: CGFloat {
        let inset = pickerKeyboard.bottomInset
        return keyboardHeight > 0 ? max(keyboardHeight, 240 + inset) : 300 + inset
    }

    private func openPicker(_ tab: MediaPicker.Tab) {
        pickerKeyboard.onClose = { closePicker() }
        if let sharedLift { pickerKeyboard.lift = sharedLift }
        pickerKeyboard.reset(height: pickerHeight)
        pickerTab = tab
        focused = true
    }

    private func closePicker() {
        focused = false
        pickerSearching = false
        pickerTab = nil
    }

    private func setSearching(_ searching: Bool) {
        pickerSearching = searching
        focused = !searching
    }

    private func shrinkPicker() {
        if pickerSearching { setSearching(false) }
        pickerKeyboard.collapse()
    }

    private func deleteBackward() {
        if let match = draft.firstMatch(of: /\u{2060}:[^:\s]+:$/) {
            draft.removeSubrange(match.range)
        } else if !draft.isEmpty {
            draft.removeLast()
        }
    }

    private var galleryToggle: some View {
        Button {
            prefs.sendAsGallery.toggle()
            withAnimation { showGalleryNote = prefs.sendAsGallery }
        } label: {
            Image("ph-images-regular")
                .font(.system(size: WZ.SizeIcon.md))
                .foregroundStyle(prefs.sendAsGallery ? theme.accent : theme.textMuted)
                .frame(width: WZ.Space.space10, height: WZ.Size.composerMin)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("attachment.sendAsGallery")
        .accessibilityHint("attachment.sendAsGalleryNote")
        .accessibilityAddTraits(prefs.sendAsGallery ? .isSelected : [])
    }

    private var galleryNote: some View {
        VStack(alignment: .leading, spacing: WZ.Space.space1) {
            Text("attachment.sendAsGallery").foregroundStyle(theme.textPrimary)
            Text("attachment.sendAsGalleryNote").foregroundStyle(theme.textMuted)
        }
        .font(.wizard(WZ.FontSize.sm))
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, WZ.Space.space5)
        .padding(.top, WZ.Space.space3)
        .transition(.opacity)
        .task {
            try? await Task.sleep(for: .seconds(4))
            withAnimation { showGalleryNote = false }
        }
    }

    private var panelToggle: some View {
        Button {
            if pickerTab != nil {
                pickerSearching = false
                pickerTab = nil
                focused = true
            } else {
                openPicker(lastPickerTab)
            }
        } label: {
            Group {
                if pickerTab != nil {
                    Image("ph-keyboard-regular").font(.system(size: WZ.SizeIcon.md))
                } else {
                    Image("Sticker").resizable().frame(width: WZ.SizeIcon.md, height: WZ.SizeIcon.md)
                }
            }
            .foregroundStyle(theme.textMuted)
            .frame(width: WZ.Space.space10, height: WZ.Size.composerMin)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(pickerTab != nil ? String(localized: "composer.showKeyboard") : String(localized: "room.settings.widgets.stickers"))
    }

    private var plusBubble: some View {
        Menu {
            if UIImagePickerController.isSourceTypeAvailable(.camera) {
                Button { showCamera = true } label: { Label(menu: String(localized: "composer.camera"), icon: "ph-camera-regular") }
            }
            Button { showPhotos = true } label: { Label(menu: String(localized: "composer.photosVideos"), icon: "ph-images-regular") }
            Button { showFiles = true } label: { Label(menu: String(localized: "composer.file"), icon: "ph-file-regular") }
            if UIPasteboard.general.hasImages {
                Button { pasteImages() } label: { Label(menu: String(localized: "composer.pasteImage"), icon: "ph-clipboard-text-regular") }
            }
            Divider()
            Button { showLocation = true } label: { Label(menu: String(localized: "composer.location.share"), icon: "ph-map-pin-regular") }
            Button { showPoll = true } label: { Label(menu: String(localized: "composer.poll.create"), icon: "ph-chart-bar-horizontal-regular") }
            Button {
                formatting.toggle()
                if formatting { focused = true }
            } label: {
                Label(menu: String(localized: "composer.formatting.toolbar"), icon: "ph-text-aa-regular")
            }
        } label: {
            Image("ph-plus-regular")
                .font(.system(size: WZ.SizeIcon.md, weight: .medium))
                .foregroundStyle(theme.textPrimary)
                .frame(width: WZ.Size.composerMin, height: WZ.Size.composerMin)
                .floatingGlass(in: Circle())
        }
        .menuOrder(.fixed)
        .accessibilityLabel(String(localized: "composer.attach"))
    }

    private var voiceBubble: some View {
        glassBubble("ph-microphone-regular", label: String(localized: "composer.voice.record")) {
            if pickerTab != nil { closePicker() }
            Task { await recorder.start() }
        }
        .disabled(recorder.state == .requesting)
        .transition(.scale.combined(with: .opacity))
    }

    private func glassBubble(_ icon: String, label: String, color: Color? = nil, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(icon)
                .font(.system(size: WZ.SizeIcon.md, weight: .medium))
                .foregroundStyle(color ?? theme.textPrimary)
                .frame(width: WZ.Size.composerMin, height: WZ.Size.composerMin)
                .contentShape(Circle())
                .floatingGlass(in: Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private func accentIcon(_ icon: String) -> some View {
        Image(icon)
            .font(.system(size: WZ.SizeIcon.md, weight: .bold))
            .foregroundStyle(theme.textOnAccent)
            .frame(width: WZ.Size.composerMin, height: WZ.Size.composerMin)
            .background(theme.accent, in: Circle())
    }

    private var sendBubble: some View {
        Button {
            Task { await submit() }
        } label: {
            accentIcon(editing == nil ? "ph-paper-plane-right-fill" : "ph-check-bold")
        }
        .buttonStyle(.plain)
        .disabled(!canSend)
        .opacity(canSend ? 1 : 0.5)
        .accessibilityLabel(editing == nil ? String(localized: "composer.send") : String(localized: "composer.saveEdit"))
        .transition(.scale.combined(with: .opacity))
    }

    private var inputField: some View {
        ComposerTextView(
            text: $draft, selection: $selection, isFocused: $focused,
            placeholder: editing != nil ? String(localized: "composer.editMessage")
                : threadRoot != nil ? String(localized: "timeline.replyInThread")
                : L10n.format("composer.messageRoom", "\(room.displayName)"),
            font: Font.wizardUIFont(17),
            textColor: UIColor(theme.textPrimary),
            placeholderColor: UIColor(theme.textMuted),
            tintColor: UIColor(theme.accent),
            emotes: emoteImages,
            mentionColors: mentions.mapValues { UIColor($0 == session.userId ? theme.danger : theme.accent) },
            roomMentionColor: UIColor(theme.danger),
            customInput: pickerTab != nil && !pickerSearching ? pickerKeyboard.view : nil,
            updateCustomInput: {
                guard let pickerTab else { return }
                pickerKeyboard.setContent(key: "\(pickerTab)|\(theme.id)|\(colorScheme)", style: UIUserInterfaceStyle(colorScheme)) {
                    keyboardPanel(pickerTab)
                }
            },
            onTapWithCustomInput: { pickerTab = nil },
            onPaste: addPasted)
            .onChange(of: draft) { _, text in onTyping(!text.isEmpty) }
            .task(id: usedEmotes.keys.sorted()) { await loadEmoteImages() }
            .padding(.vertical, WZ.Space.space5)
            .padding(.leading, WZ.Space.space6)
            .frame(minHeight: WZ.Size.composerMin)
    }

    private var formatBar: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: WZ.Space.space1) {
                // The same options as the web's toolbar, written as the Markdown sending turns into formatting
                formatButton("ph-text-b-regular", label: "composer.formatting.bold") { wrap("**", "**") }
                formatButton("ph-text-italic-regular", label: "composer.formatting.italic") { wrap("_", "_") }
                formatButton("ph-text-strikethrough-regular", label: "composer.formatting.strikethrough") { wrap("~~", "~~") }
                formatButton("ph-code-regular", label: "composer.formatting.code") {
                    if draft[selectedRange].contains("\n") { wrap("```\n", "\n```", block: true) } else { wrap("`", "`") }
                }
                formatButton("ph-text-h-regular", label: "composer.formatting.heading") { prefixLines("# ") }
                formatButton("ph-list-bullets-regular", label: "composer.formatting.bulletList") { prefixLines("- ") }
                formatButton("ph-list-numbers-regular", label: "composer.formatting.numberedList") { numberLines() }
                formatButton("ph-quotes-regular", label: "composer.formatting.quote") { prefixLines("> ") }
                formatButton("ph-link-regular", label: "composer.formatting.link") { wrap("[", "](https://)") }
                if formatting {
                    formatButton("ph-x-regular", label: "common.close") { formatting = false }
                        .foregroundStyle(theme.textMuted)
                }
            }
        }
        .foregroundStyle(theme.textPrimary)
    }

    private func formatButton(_ icon: String, label: LocalizedStringKey, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(icon)
                .font(.system(size: WZ.SizeIcon.sm, weight: .semibold))
                .frame(width: WZ.Space.space10, height: WZ.Space.space9)
        }
        .accessibilityLabel(label)
    }

    private var hasSelection: Bool { selection.length > 0 }

    private var selectedRange: Range<String.Index> {
        Range(selection, in: draft) ?? draft.endIndex..<draft.endIndex
    }

    private func setCursor(_ index: String.Index) {
        selection = NSRange(index..<index, in: draft)
    }

    private func wrap(_ open: String, _ close: String, block: Bool = false) {
        let range = selectedRange
        let selected = String(draft[range])
        var before = String(draft[..<range.lowerBound])
        if block, !before.isEmpty, !before.hasSuffix("\n") { before += "\n" }
        let after = String(draft[range.upperBound...])
        draft = before + open + selected + close + after
        let cursorOffset = before.count + open.count + selected.count + (selected.isEmpty ? 0 : close.count)
        setCursor(draft.index(draft.startIndex, offsetBy: cursorOffset))
    }

    private func numberLines() {
        var number = 0
        prefixLines { _ in
            number += 1
            return "\(number). "
        }
    }

    private func prefixLines(_ prefix: String) {
        prefixLines { _ in prefix }
    }

    private func prefixLines(_ prefix: (Substring) -> String) {
        let range = selectedRange
        let lineStart = draft[..<range.lowerBound].lastIndex(of: "\n").map { draft.index(after: $0) } ?? draft.startIndex
        let lineEnd = draft[range.upperBound...].firstIndex(of: "\n") ?? draft.endIndex
        let lines = draft[lineStart..<lineEnd].split(separator: "\n", omittingEmptySubsequences: false)
        let replaced = lines.map { prefix($0) + $0 }.joined(separator: "\n")
        let startOffset = draft.distance(from: draft.startIndex, to: lineStart)
        draft.replaceSubrange(lineStart..<lineEnd, with: replaced)
        setCursor(draft.index(draft.startIndex, offsetBy: startOffset + replaced.count))
    }

    private func contextTitle(_ title: String, _ name: (String, NameStyle)?) -> AttributedString {
        guard let name else { return AttributedString(title) }
        return withNameStyles(AttributedString(title), [name], size: WZ.FontSize.sm) { $0.font = .wizard(WZ.FontSize.sm, .semibold) }
    }

    private func contextBar(icon: String, title: String, text: String, emotes: [String: String] = [:],
                            name: (String, NameStyle)? = nil, onClose: @escaping () -> Void) -> some View {
        HStack(spacing: WZ.Space.space4) {
            Image(icon).foregroundStyle(theme.textMuted)
            HStack(spacing: WZ.Space.space3) {
                Text(contextTitle(title, name))
                    .layoutPriority(1)
                EmojiText(text: text, emotes: emotes, size: WZ.FontSize.sm * 1.2)
            }
            .font(.wizard(WZ.FontSize.sm))
            .foregroundStyle(theme.textMuted)
            .lineLimit(1)
            Spacer(minLength: WZ.Space.space0)
            Button(action: onClose) {
                Image("ph-x-circle-regular").font(.system(size: WZ.SizeIcon.md))
            }
            .foregroundStyle(theme.textMuted)
            .accessibilityLabel(String(localized: "common.cancel"))
        }
        .padding(.horizontal, WZ.Space.space5)
        .padding(.top, WZ.Space.space4)
        .padding(.bottom, WZ.Space.space1)
    }

    private var canBeGallery: Bool { attachments.filter(\.fitsGallery).count > 1 }

    private var attachmentTray: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: WZ.Space.space4) {
                ForEach(attachments) { attachment in
                    ZStack(alignment: .topTrailing) {
                        Group {
                            if let thumbnail = attachment.thumbnail {
                                Image(uiImage: thumbnail).resizable().scaledToFill()
                            } else {
                                VStack(spacing: WZ.Space.space2) {
                                    Image(attachment.isVideo ? "ph-video-camera-regular" : "ph-file-regular")
                                        .font(.system(size: WZ.SizeIcon.md))
                                    Text(attachment.url.lastPathComponent)
                                        .font(.wizard(WZ.FontSize.xs))
                                        .lineLimit(2)
                                }
                                .foregroundStyle(theme.textMuted)
                                .padding(WZ.Space.space3)
                            }
                        }
                        .frame(width: WZ.SizeAvatar.xl, height: WZ.SizeAvatar.xl)
                        .background(theme.fill)
                        .clipShape(RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
                        Button {
                            attachments.removeAll { $0.id == attachment.id }
                        } label: {
                            Image("ph-x-circle-regular")
                                .symbolRenderingMode(.palette)
                                .foregroundStyle(theme.textOnAccent, theme.overlay)
                                .font(.system(size: WZ.SizeIcon.md))
                        }
                        .offset(x: WZ.Space.space3, y: -WZ.Space.space3)
                        .accessibilityLabel(String(localized: "common.remove"))
                    }
                }
                ForEach(0..<preparing, id: \.self) { _ in
                    ProgressView()
                        .tint(theme.textMuted)
                        .frame(width: WZ.SizeAvatar.xl, height: WZ.SizeAvatar.xl)
                        .background(theme.fill, in: RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
                        .accessibilityLabel(String(localized: "composer.preparing"))
                }
            }
            .padding(.horizontal, WZ.Space.space5)
            .padding(.top, WZ.Space.space5)
        }
    }

    private func addPhotos(_ items: [PhotosPickerItem]) async {
        for item in items {
            defer { preparing = max(preparing - 1, 0) }
            guard let data = try? await item.loadTransferable(type: Data.self) else { continue }
            let type = item.supportedContentTypes.first { $0.conforms(to: .image) || $0.conforms(to: .movie) }
                ?? .jpeg
            let ext = type.preferredFilenameExtension ?? "jpg"
            let name = "\(type.conforms(to: .movie) ? "video" : "image")-\(Int(Date().timeIntervalSince1970)).\(ext)"
            guard let url = try? MediaMetadata.temporaryCopy(of: data, filename: name) else { continue }
            attachments.append(PendingAttachment(url: url, thumbnail: type.conforms(to: .image) ? UIImage(data: data) : nil,
                                                 isVideo: type.conforms(to: .movie)))
        }
        photoItems = []
    }

    private var draftKey: String { threadRoot.map { "draft.\(room.id).\($0)" } ?? "draft.\(room.id)" }

    private func addPasted(_ providers: [NSItemProvider]) {
        let media = providers.filter { provider in
            [UTType.image, .movie, .fileURL, .pdf].contains { provider.hasItemConformingToTypeIdentifier($0.identifier) }
        }
        guard !media.isEmpty else { return }
        preparing += media.count
        for provider in media {
            Task {
                defer { preparing = max(preparing - 1, 0) }
                if provider.hasItemConformingToTypeIdentifier(UTType.image.identifier),
                   let data = await loadData(provider, type: .image) {
                    addData(data)
                } else if let type = [UTType.movie, .pdf, .fileURL].first(where: { provider.hasItemConformingToTypeIdentifier($0.identifier) }),
                          let url = await loadFile(provider, type: type) {
                    let isVideo = type == .movie
                    attachments.append(PendingAttachment(url: url, thumbnail: nil, isVideo: isVideo))
                }
            }
        }
    }

    private func loadData(_ provider: NSItemProvider, type: UTType) async -> Data? {
        await withCheckedContinuation { continuation in
            provider.loadDataRepresentation(forTypeIdentifier: type.identifier) { data, _ in
                continuation.resume(returning: data)
            }
        }
    }

    private func loadFile(_ provider: NSItemProvider, type: UTType) async -> URL? {
        await withCheckedContinuation { continuation in
            provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, _ in
                guard let url, let data = try? Data(contentsOf: url),
                      let copy = try? MediaMetadata.temporaryCopy(of: data, filename: url.lastPathComponent) else {
                    continuation.resume(returning: nil)
                    return
                }
                continuation.resume(returning: copy)
            }
        }
    }

    private func pasteImages() {
        for image in UIPasteboard.general.images ?? [] {
            if let data = image.jpegData(compressionQuality: 0.9) { addData(data, ext: "jpg") }
        }
    }

    private func addData(_ data: Data, ext: String? = nil) {
        let isImage = UIImage(data: data) != nil
        let isGif = data.starts(with: [0x47, 0x49, 0x46])
        let fileExt = ext ?? (isGif ? "gif" : isImage ? "jpg" : "bin")
        let name = "\(isImage ? "image" : "file")-\(Int(Date().timeIntervalSince1970 * 1000)).\(fileExt)"
        guard let url = try? MediaMetadata.temporaryCopy(of: data, filename: name) else { return }
        attachments.append(PendingAttachment(url: url, thumbnail: isImage ? UIImage(data: data) : nil, isVideo: false))
    }

    private func addCapturedVideo(_ url: URL) {
        guard let data = try? Data(contentsOf: url),
              let copy = try? MediaMetadata.temporaryCopy(of: data, filename: "video-\(Int(Date().timeIntervalSince1970)).\(url.pathExtension.isEmpty ? "mov" : url.pathExtension)")
        else { return }
        attachments.append(PendingAttachment(url: copy, thumbnail: nil, isVideo: true))
    }

    private func addFiles(_ urls: [URL]) {
        for url in urls {
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            guard let data = try? Data(contentsOf: url),
                  let copy = try? MediaMetadata.temporaryCopy(of: data, filename: url.lastPathComponent) else { continue }
            let type = UTType(filenameExtension: url.pathExtension)
            attachments.append(PendingAttachment(url: copy,
                                                 thumbnail: type?.conforms(to: .image) == true ? UIImage(data: data) : nil,
                                                 isVideo: type?.conforms(to: .movie) == true))
        }
    }

    private var voiceRow: some View {
        HStack(spacing: WZ.Space.space4) {
            glassBubble("ph-trash-regular", label: String(localized: "composer.voice.cancel"), color: theme.error) {
                recorder.cancel()
            }
            Group {
                if let recording = recorder.recording {
                    VoicePreview(playback: recorder.playback, recording: recording)
                } else {
                    HStack(spacing: WZ.Space.space4) {
                        Circle().fill(theme.danger).frame(width: WZ.Space.space4, height: WZ.Space.space4)
                        VoiceTime(seconds: recorder.elapsed)
                        WaveformView(samples: Array(recorder.samples.suffix(60)), progress: 1)
                            .frame(height: WZ.Space.space8)
                    }
                    .padding(.leading, WZ.Space.space5)
                }
            }
            .padding(.trailing, WZ.Space.space5)
            .frame(height: WZ.Size.composerMin)
            .floatingGlass(in: Capsule())
            ZStack {
                if recorder.state == .recorded {
                    Button { sendRecording() } label: { accentIcon("ph-paper-plane-right-fill") }
                        .buttonStyle(.plain)
                        .accessibilityLabel(String(localized: "composer.voice.send"))
                        .transition(.scale.combined(with: .opacity))
                } else {
                    glassBubble("ph-stop-fill", label: String(localized: "composer.voice.stop")) { recorder.stop() }
                        .transition(.scale.combined(with: .opacity))
                }
            }
        }
        .animation(.spring(duration: WZ.MotionDuration.slow), value: recorder.state)
    }

    private func sendRecording() {
        guard let recording = recorder.take() else { return }
        let reply = replyTo?.eventId
        replyTo = nil
        sent += 1
        focused = false
        Task {
            await timeline.sendVoiceMessage(at: recording.url, duration: recording.duration,
                                            waveform: recording.waveform, replyTo: reply)
        }
    }

    private enum Suggestion: Identifiable {
        case member(Member)
        case roomMention(String)
        case emoji(Emoji)
        case custom(PackImage)
        case command(String, String)
        case room(id: String, name: String, avatarUrl: String?, detail: String?, link: String)

        var id: String {
            switch self {
            case .member(let member): return "m\(member.userId)"
            case .roomMention(let label): return "a\(label)"
            case .emoji(let emoji): return "e\(emoji.u)"
            case .custom(let image): return "c\(image.id)"
            case .command(let name, _): return "/\(name)"
            case .room(_, _, _, _, let link): return "r\(link)"
            }
        }
    }

    private var currentToken: String? {
        guard let last = draft.split(separator: " ", omittingEmptySubsequences: false).last,
              !last.isEmpty, !last.contains("\n") else { return nil }
        return last.hasPrefix("(@") ? String(last.dropFirst()) : String(last)
    }

    static func shortcode(_ code: String, matches query: String) -> Bool {
        let spaced = code.replacing(/([a-z0-9])([A-Z])/) { "\($0.1) \($0.2)" }
        let parts = spaced.split { $0 == "_" || $0 == "-" || $0 == " " }.map { $0.lowercased() }
        return code.lowercased().hasPrefix(query) || parts.contains { $0.hasPrefix(query) }
    }

    private static func ranked<T>(_ items: [T], query: String, code: (T) -> String, uses: (T) -> Int) -> [T] {
        items.enumerated().map { (index: $0.offset, item: $0.element, code: code($0.element).lowercased(),
                                  part: shortcode(code($0.element), matches: query), uses: uses($0.element)) }
            .sorted { a, b in
                if (a.code == query) != (b.code == query) { return a.code == query }
                if a.code.hasPrefix(query) != b.code.hasPrefix(query) { return a.code.hasPrefix(query) }
                if a.part != b.part { return a.part }
                if a.code.count != b.code.count { return a.code.count < b.code.count }
                if a.uses != b.uses { return a.uses > b.uses }
                return a.index < b.index
            }
            .map(\.item)
    }

    private var suggestions: [Suggestion] {
        if draft.hasPrefix("/"), !draft.contains(" ") {
            let query = draft.dropFirst().lowercased()
            return SlashCommand.all.filter { $0.name.hasPrefix(query) }.map { .command($0.name, $0.description) }
        }
        guard let token = currentToken else { return [] }
        if token.hasPrefix("@") {
            let query = token.dropFirst().lowercased()
            let roomMentions: [Suggestion] = room.isDirect || room.isInvite ? [] : RoomMention.options
                .filter { query.isEmpty || $0.dropFirst().hasPrefix(query) }
                .prefix(query.isEmpty ? 1 : 3)
                .map { .roomMention($0) }
            let matched: [Suggestion] = members.filter {
                query.isEmpty || ($0.displayName ?? "").localizedCaseInsensitiveContains(query) || $0.userId.localizedCaseInsensitiveContains(query)
            }.prefix(6).map { .member($0) }
            return roomMentions + matched
        }
        if token.hasPrefix("#"), !token.dropFirst().contains("#") {
            let query = String(token.dropFirst())
            let roomList = session.roomList
            let rooms: [Suggestion] = (roomList?.joinedRooms ?? [])
                .filter { !$0.isDirect && !$0.isInvite && !$0.isTombstoned }
                .map { .room(id: $0.id, name: $0.displayName, avatarUrl: $0.avatarUrl,
                             detail: $0.isSpace ? String(localized: "explore.typeSpace") : $0.canonicalAlias,
                             link: RoomLinks.link($0)) }
            let joinedIds = Set((roomList?.joinedRooms ?? []).map(\.id))
            let spaces: [Suggestion] = (roomList?.allSpaces ?? []).filter { !joinedIds.contains($0.id) }
                .map { .room(id: $0.id, name: $0.name, avatarUrl: $0.avatarUrl, detail: String(localized: "explore.typeSpace"),
                             link: RoomLinks.link($0)) }
            let matches = (rooms + spaces).filter {
                guard case .room(_, let name, _, let detail, _) = $0 else { return false }
                return query.isEmpty || name.localizedCaseInsensitiveContains(query)
                    || (detail?.localizedCaseInsensitiveContains(query) ?? false)
            }
            let starting = matches.filter { if case .room(_, let name, _, _, _) = $0 { return name.lowercased().hasPrefix(query.lowercased()) } else { return false } }
            let rest = matches.filter { item in !starting.contains { $0.id == item.id } }
            return Array((starting + rest).prefix(6))
        }
        if token.hasPrefix(":"), token.count >= 2, !token.dropFirst().contains(":") {
            let query = token.dropFirst().lowercased()
            let uses = Dictionary(recentEmoji.entries.map { ($0.url ?? $0.emoji, $0.total ?? 0) }, uniquingKeysWith: max)
            let customMatches = packs.flatMap { $0.images.filter { $0.isEmoticon && Self.shortcode($0.shortcode, matches: query) } }
            let custom = Self.ranked(customMatches, query: query, code: \.shortcode, uses: { uses[$0.url] ?? 0 })
                .prefix(4).map { Suggestion.custom($0) }
            let emoji = Self.ranked(Emoji.all.filter { $0.hasKey(startingWith: query) }, query: query,
                                    code: { $0.s.first ?? $0.l }, uses: { uses[$0.e] ?? 0 })
                .prefix(6).map { Suggestion.emoji($0) }
            return Array(custom) + Array(emoji)
        }
        return []
    }

    @ViewBuilder
    private var voiceNotice: some View {
        if recorder.state == .denied {
            notice(String(localized: "composer.voice.micPermission"), action: String(localized: "common.settings")) {
                if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
            }
        } else {
            notice(String(localized: "composer.voice.failed"))
        }
    }

    private func notice(_ text: String, action: String? = nil, perform: @escaping () -> Void = {}) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: WZ.Space.space4) {
            Image("ph-warning-circle-regular")
                .font(.system(size: WZ.SizeIcon.sm))
                .foregroundStyle(theme.danger)
            Text(text)
                .font(.wizard(WZ.FontSize.sm))
                .foregroundStyle(theme.textPrimary)
                .frame(maxWidth: .infinity, alignment: .leading)
                .multilineTextAlignment(.leading)
            if let action {
                Button(action, action: perform)
                    .font(.wizard(WZ.FontSize.sm, .semibold))
                    .foregroundStyle(theme.accent)
            }
        }
        .padding(.horizontal, WZ.Space.space5)
        .padding(.vertical, WZ.Space.space4)
        .floatingGlass(in: RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous))
    }

    private var suggestionList: some View {
        VStack(alignment: .leading, spacing: WZ.Space.space0) {
            ForEach(suggestions) { suggestion in
                Button {
                    apply(suggestion)
                } label: {
                    HStack(spacing: WZ.Space.space4) {
                        switch suggestion {
                        case .member(let member):
                            AvatarView(name: member.displayName ?? member.userId, url: member.avatarUrl, id: member.userId, size: WZ.SizeAvatar.sm)
                            Text(member.displayName ?? member.userId).font(.wizard(WZ.FontSize.md, .medium))
                            Text(member.userId).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.textMuted)
                        case .roomMention(let label):
                            AvatarView(name: String(label.dropFirst()), url: room.avatarUrl, id: room.id, size: WZ.SizeAvatar.sm)
                            Text(String(label.dropFirst())).font(.wizard(WZ.FontSize.md, .medium))
                            Text(String(localized: "timeline.roomMentionNotify")).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.textMuted)
                        case .emoji(let emoji):
                            Text(emoji.u).font(.system(size: WZ.SizeIcon.lg)).frame(width: WZ.Space.space8)
                            Text(":\(emoji.s.first ?? emoji.l):").font(.wizard(WZ.FontSize.md))
                        case .custom(let image):
                            PackThumb(url: image.url).frame(width: WZ.Space.space8, height: WZ.Space.space8)
                            Text(":\(image.shortcode):").font(.wizard(WZ.FontSize.md))
                        case .room(let id, let name, let avatarUrl, let detail, _):
                            AvatarView(name: name, url: avatarUrl, id: id, size: WZ.SizeAvatar.sm)
                            Text(name).font(.wizard(WZ.FontSize.md, .medium))
                            if let detail { Text(detail).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.textMuted) }
                        case .command(let name, let description):
                            Text("/\(name)").font(.wizard(WZ.FontSize.md, .semibold)).frame(minWidth: WZ.SizeAvatar.xl, alignment: .leading)
                            Text(LocalizedStringKey(description)).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.textMuted)
                        }
                        Spacer(minLength: 0)
                    }
                    .lineLimit(1)
                    .foregroundStyle(theme.textPrimary)
                    .padding(.horizontal, WZ.Space.space5)
                    .frame(minHeight: WZ.Space.space10)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.vertical, WZ.Space.space2)
        .floatingGlass(in: RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous))
    }

    private func apply(_ suggestion: Suggestion) {
        switch suggestion {
        case .command(let name, _):
            draft = "/\(name) "
            return
        default: break
        }
        guard let token = currentToken else { return }
        draft.removeLast(token.count)
        switch suggestion {
        case .member(let member):
            // "@name" in the text, linked to the user in the HTML
            let name = member.displayName.map { "@" + $0 } ?? member.userId
            mentions[name] = member.userId
            draft += name + " "
        case .roomMention(let label):
            draft += label + " "
        case .room(_, let name, _, _, let link):
            let label = "#" + name
            roomLinks[label] = link
            draft += label + " "
        case .emoji(let emoji):
            recentEmoji.use(emoji.u, label: Emoji.label(of: emoji.u))
            draft += emoji.u + " "
        case .custom(let image):
            recentEmoji.use(":\(image.shortcode):", label: image.shortcode, url: image.url)
            usedEmotes[image.shortcode] = image
            draft += Self.markedEmote(image.shortcode) + " "
        case .command: break
        }
    }

    private func loadEmoteImages() async {
        guard let mediaLoader else { return }
        let height = ceil(Font.wizardUIFont(17).lineHeight)
        for (code, image) in usedEmotes where emoteImages[code] == nil {
            let source: MediaSource = .object(["url": .string(image.url)])
            guard let loaded = await mediaLoader.image(for: source, thumbnailSize: 96, animated: prefs.autoplayGifs)
            else { continue }
            emoteImages[code] = InlineEmoji.scaled(loaded, height: height, scale: displayScale)
        }
    }

    static func emotes(in blocks: [RichBlock]) -> [String: PackImage] {
        var found: [String: PackImage] = [:]
        for (text, url) in blocks.emoticons {
            let code = text.trimmingCharacters(in: CharacterSet(charactersIn: ":"))
            found[code] = PackImage(shortcode: code, url: url, emoticon: true, sticker: false)
        }
        return found
    }

    private func insertEmoji(_ text: String, _ image: PackImage?) {
        if let image { usedEmotes[image.shortcode] = image }
        draft += image.map { Self.markedEmote($0.shortcode) } ?? text
    }

    private func submit() async {
        let text = prefs.emoticonsToEmoji ? Emoticons.replace(trimmed) : trimmed
        let reply = replyTo?.eventId
        sent += 1
        if editing == nil { ShareSender.donate(room, avatar: room.avatarUrl.flatMap { mediaLoader?.cachedThumbnail($0) }) }
        // The keyboard stays up so you can keep typing.

        if let editing {
            self.editing = nil
            draft = ""
            let html = await Self.richHtml(text, emotes: usedEmotes, mentions: mentions, client: session.client)
            let userIds = mentions.filter { text.contains($0.key) && $0.value != session.userId }.map(\.value)
            let room = RoomMention.isIn(text)
            usedEmotes = [:]
            mentions = [:]
            await timeline.edit(editing, newText: Self.withoutEmoteMarks(text), html: html,
                                mentions: Mentions(userIds: Array(Set(userIds)).sorted(), room: room ? true : nil))
            return
        }

        if !attachments.isEmpty {
            var pending = attachments
            let gallery = prefs.sendAsGallery && canBeGallery ? pending.filter(\.fitsGallery) : []
            attachments = []
            draft = ""
            replyTo = nil
            let html = text.isEmpty ? nil : await Self.richHtml(text, emotes: usedEmotes, mentions: mentions, client: session.client)
            let userIds = mentions.filter { text.contains($0.key) && $0.value != session.userId }.map(\.value)
            let room = RoomMention.isIn(text)
            usedEmotes = [:]
            mentions = [:]
            let caption = text.isEmpty ? nil : Self.withoutEmoteMarks(text)
            let mentioned = Mentions(userIds: Array(Set(userIds)).sorted(), room: room ? true : nil)
            if gallery.isEmpty {
                await timeline.sendFiles(pending.map(\.url), caption: caption, captionHtml: html, mentions: mentioned, replyTo: reply)
            } else {
                pending.removeAll(where: \.fitsGallery)
                await timeline.sendGalleries(gallery.map(\.url), caption: caption, captionHtml: html, mentions: mentioned, replyTo: reply)
                await timeline.sendFiles(pending.map(\.url))
            }
            return
        }

        draft = ""
        replyTo = nil
        if text.hasPrefix("/"), !text.hasPrefix("//"),
           let result = await SlashCommand.run(Self.withoutEmoteMarks(text), timeline: timeline, session: session, replyTo: reply) {
            switch result {
            case .unknown: await send(text, replyTo: reply)
            case .confirmLeave: confirmingLeave = true
            case .handled: break
            }
            return
        }
        await send(text.hasPrefix("//") ? String(text.dropFirst()) : text, replyTo: reply)
    }

    private func send(_ message: String, replyTo: String?) async {
        let links = roomLinks.filter { message.contains($0.key) }.sorted { $0.key.count > $1.key.count }
        let text = links.reduce(message) { body, entry in
            body.replacingOccurrences(of: entry.key, with: RoomLinks.target(entry.value) ?? entry.value)
        }
        let html = await Self.richHtml(text, emotes: usedEmotes, mentions: mentions, client: session.client,
                                       roomLinks: Dictionary(links.map { (RoomLinks.target($0.value) ?? $0.value, $0.value) },
                                                             uniquingKeysWith: { first, _ in first }))
        // Always set (even empty) so legacy push rules don't fire
        let userIds = mentions.filter { text.contains($0.key) && $0.value != session.userId }.map(\.value)
        let room = RoomMention.isIn(text)
        usedEmotes = [:]
        mentions = [:]
        roomLinks = [:]
        let link = attachesLinkPreviews ? MessageText.firstTypedLink(in: text) : nil
        let linkPreview: LinkPreviewChoice? = link.map { $0 == removedLink ? .hide : .attach(.init(url: $0)) }
        removedLink = nil
        await timeline.send(Self.withoutEmoteMarks(text), html: html, replyTo: replyTo,
                            mentions: Mentions(userIds: Array(Set(userIds)).sorted(), room: room ? true : nil),
                            linkPreview: linkPreview)
    }

    /// Builds HTML only when the message has custom emoji or mentions (otherwise the core turns
    /// the Markdown into HTML); its Markdown is rendered first so formatting isn't lost.
    static func richHtml(_ text: String, emotes: [String: PackImage], mentions: [String: String],
                         client: WizardClient?, roomLinks: [String: String] = [:]) async -> String? {
        let usedEmotes = emotes.filter { text.contains(markedEmote($0.key)) }
        let usedMentions = mentions.filter { text.contains($0.key) }
        let usedRooms = roomLinks.filter { text.contains($0.key) }
        guard !usedEmotes.isEmpty || !usedMentions.isEmpty || !usedRooms.isEmpty else { return nil }
        let markdown = (try? await client?.markdownToHtml(body: text)) ?? nil
        var html = markdown ?? text.replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;")
            .replacingOccurrences(of: "\n", with: "<br>")
        // Longest first, so "@Ann" doesn't match inside "@Anna"
        for (name, userId) in usedMentions.sorted(by: { $0.key.count > $1.key.count }) {
            let escaped = name.replacingOccurrences(of: "&", with: "&amp;")
                .replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;")
            html = html.replacingOccurrences(of: escaped, with: "<a href=\"https://matrix.to/#/\(userId)\">\(escaped)</a>")
        }
        for (label, link) in usedRooms.sorted(by: { $0.key.count > $1.key.count }) {
            let escaped = label.replacingOccurrences(of: "&", with: "&amp;")
                .replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;")
            html = html.replacingOccurrences(of: escaped, with: "<a href=\"\(link)\">\(escaped)</a>")
        }
        for (code, image) in usedEmotes {
            html = html.replacingOccurrences(
                of: markedEmote(code),
                with: "<img data-mx-emoticon height=\"32\" src=\"\(image.url)\" alt=\":\(code):\" title=\":\(code):\">")
        }
        return withoutEmoteMarks(html)
    }

    /// Picked custom emoji are prefixed with a word joiner, so shortcodes typed by hand stay text
    static let emoteMark = "\u{2060}"

    static func markedEmote(_ code: String) -> String { emoteMark + ":\(code):" }

    static func withoutEmoteMarks(_ text: String) -> String { text.replacingOccurrences(of: emoteMark, with: "") }

    private func sendSticker(_ sticker: PackImage) async {
        shrinkPicker()
        var info: [String: JSONValue] = [:]
        if case .object(let packInfo) = sticker.info { info = packInfo }
        let source: MediaSource = .object(["url": .string(sticker.url)])
        if info["w"] == nil || info["h"] == nil,
           let data = try? await timeline.client.media(source: source),
           let image = AnimatedImage.image(from: data, animated: false) {
            info["w"] = .number(Double(image.size.width * image.scale))
            info["h"] = .number(Double(image.size.height * image.scale))
            info["size"] = .number(Double(data.count))
            let isGif = data.starts(with: [0x47, 0x49, 0x46])
            info["mimetype"] = .string(isGif ? "image/gif" : data.starts(with: [0x89, 0x50]) ? "image/png" : "image/webp")
            if let images = CGImageSourceCreateWithData(data as CFData, nil), CGImageSourceGetCount(images) > 1 {
                info["is_animated"] = .bool(true)
            }
        }
        await timeline.sendSticker(url: sticker.url, body: sticker.text, info: .object(info), replyTo: replyTo?.eventId)
        replyTo = nil
        sent += 1
        if pickerTab == nil { focused = false }
    }

    private func sendGif(_ gif: GifFavourite) async {
        shrinkPicker()
        guard await timeline.sendGif(gif, replyTo: replyTo?.eventId) else {
            timeline.sendError = String(localized: "composer.gifSendFailed")
            return
        }
        replyTo = nil
        sent += 1
        if pickerTab == nil { focused = false }
    }
}

struct PendingAttachment: Identifiable {
    let id = UUID()
    let url: URL
    let thumbnail: UIImage?
    let isVideo: Bool
    var fitsGallery: Bool { isVideo || thumbnail != nil }
}

struct CameraPicker: UIViewControllerRepresentable {
    enum Result {
        case photo(UIImage)
        case video(URL)
    }

    let onFinish: (Result?) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onFinish: onFinish) }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.mediaTypes = [UTType.image.identifier, UTType.movie.identifier]
        picker.videoQuality = .typeHigh
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ picker: UIImagePickerController, context: Context) {}

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let onFinish: (Result?) -> Void

        init(onFinish: @escaping (Result?) -> Void) { self.onFinish = onFinish }

        func imagePickerController(_ picker: UIImagePickerController,
                                   didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let url = info[.mediaURL] as? URL {
                onFinish(.video(url))
            } else if let image = info[.originalImage] as? UIImage {
                onFinish(.photo(image))
            } else {
                onFinish(nil)
            }
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { onFinish(nil) }
    }
}

private struct VoiceTime: View {
    let seconds: TimeInterval
    @Environment(\.theme) private var theme

    var body: some View {
        Text(Duration.seconds(seconds).formatted(.time(pattern: .minuteSecond)))
            .font(.wizard(WZ.FontSize.md).monospacedDigit())
            .foregroundStyle(theme.textPrimary)
    }
}

private struct VoicePreview: View {
    @ObservedObject var playback: AudioPlayback
    let recording: VoiceRecorder.Recording
    @Environment(\.theme) private var theme

    var body: some View {
        HStack(spacing: WZ.Space.space2) {
            Button {
                playback.toggle { [url = recording.url] in url }
            } label: {
                Image(playback.isPlaying ? "ph-pause-fill" : "ph-play-fill")
                    .font(.system(size: WZ.SizeIcon.md))
                    .foregroundStyle(theme.textPrimary)
                    .frame(width: WZ.Size.composerMin, height: WZ.Size.composerMin)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(playback.isPlaying ? String(localized: "common.pause") : String(localized: "common.play"))
            HStack(spacing: WZ.Space.space4) {
                VoiceTime(seconds: recording.duration * (playback.progress > 0 ? playback.progress : 1))
                WaveformView(samples: recording.waveform, progress: playback.progress)
                    .frame(height: WZ.Space.space8)
            }
        }
    }
}

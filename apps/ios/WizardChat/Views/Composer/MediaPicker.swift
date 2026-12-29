import WizardChatCore
import SwiftUI

struct MediaPicker: View {
    enum Tab: String { case emoji, stickers, gif }

    @State var tab: Tab
    @ObservedObject var store: PacksStore
    let onEmoji: (String, PackImage?) -> Void
    let onSticker: (PackImage) -> Void
    let onGif: (GifFavourite) async -> Void
    /// Reactions only take emoji, so the other tabs are hidden.
    var emojiOnly = false

    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Group {
                switch tab {
                case .emoji: EmojiGrid(packs: store.packs) { emoji, image in
                    onEmoji(emoji, image)
                    if emojiOnly { dismiss() }
                }
                case .stickers: StickerGrid(packs: store.packs, loading: store.isLoading) { sticker in
                    onSticker(sticker)
                    dismiss()
                }
                case .gif: GifPicker { gif in
                    await onGif(gif)
                    dismiss()
                }
                }
            }
            .background(theme.bgSecondary.ignoresSafeArea())
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if !emojiOnly {
                    ToolbarItem(placement: .principal) {
                        Picker("", selection: $tab) {
                            Text(String(localized: "common.emoji")).tag(Tab.emoji)
                            Text(String(localized: "room.settings.widgets.stickers")).tag(Tab.stickers)
                            Text(String(localized: "composer.gif")).tag(Tab.gif)
                        }
                        .pickerStyle(.segmented)
                        .frame(width: WZ.Size.sidebar)
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(String(localized: "common.done")) { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .tint(theme.control)
    }
}

struct MediaPickerPanel<Drag: Gesture>: View {
    @Binding var tab: MediaPicker.Tab
    @Binding var searching: Bool
    @ObservedObject var store: PacksStore
    let onEmoji: (String, PackImage?) -> Void
    let onSticker: (PackImage) -> Void
    let onGif: (GifFavourite) async -> Void
    let onBackspace: () -> Void
    let onManage: () -> Void
    let drag: Drag

    @Environment(\.theme) private var theme
    @State private var search = ""

    var body: some View {
        VStack(spacing: WZ.Space.space0) {
            HStack(spacing: WZ.Space.space3) {
                if searching {
                    SearchBar(text: $search, prompt: prompt, inset: false, autoFocus: true)
                    Button(String(localized: "common.cancel")) {
                        search = ""
                        withAnimation(.smooth(duration: WZ.MotionDuration.slow)) { searching = false }
                    }
                    .foregroundStyle(theme.control)
                } else {
                    rowButton("ph-pencil-simple-regular", "settings.emojisStickers.title", action: onManage)
                    Spacer(minLength: 0)
                    PickerBar {
                        tabButton(.emoji, "common.emoji") { Icon("smiley", size: WZ.SizeIcon.md) }
                        tabButton(.stickers, "room.settings.widgets.stickers") {
                            Image("Sticker").resizable().frame(width: WZ.SizeIcon.md, height: WZ.SizeIcon.md)
                        }
                        tabButton(.gif, "composer.gif") { Icon("gif", size: WZ.SizeIcon.md) }
                    }
                    Spacer(minLength: 0)
                    rowButton("ph-magnifying-glass-regular", "common.search") {
                        withAnimation(.smooth(duration: WZ.MotionDuration.slow)) { searching = true }
                    }
                }
            }
            .frame(height: WZ.Space.space11)
            .padding(.horizontal, WZ.Space.space4)
            .padding(.bottom, WZ.Space.space2)
            .contentShape(Rectangle())
            .simultaneousGesture(drag)
            switch tab {
            case .emoji:
                EmojiGrid(packs: store.packs, search: search, onBackspace: onBackspace, onPick: onEmoji)
            case .stickers:
                StickerGrid(packs: store.packs, loading: store.isLoading, search: search, onPick: onSticker)
            case .gif:
                GifPicker(search: search, onPick: onGif)
            }
        }
        .tint(theme.control)
        .onChange(of: tab) { _, _ in
            search = ""
            searching = false
        }
    }

    private func rowButton(_ image: String, _ label: String.LocalizationValue, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(image)
                .font(.system(size: WZ.SizeIcon.md))
                .frame(width: WZ.Space.space11, height: WZ.Space.space11)
                .contentShape(Rectangle())
        }
        .foregroundStyle(theme.textPrimary)
        .accessibilityLabel(String(localized: label))
    }

    private func tabButton<Content: View>(_ value: MediaPicker.Tab, _ title: String.LocalizationValue,
                                          @ViewBuilder icon: @escaping () -> Content) -> some View {
        PickerBarButton(label: String(localized: title), selected: tab == value, action: { tab = value }) {
            icon().padding(.horizontal, WZ.Space.space6)
        }
    }

    private var prompt: LocalizedStringKey {
        switch tab {
        case .emoji: "composer.searchEmoji"
        case .stickers: "composer.searchStickers"
        case .gif: "composer.searchGifs"
        }
    }
}

struct PickerBar<Items: View, Trailing: View>: View {
    @ViewBuilder let items: () -> Items
    @ViewBuilder var trailing: () -> Trailing

    var body: some View {
        HStack(spacing: WZ.Space.space1) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: WZ.Space.space1, content: items)
                    .padding(.horizontal, WZ.Space.space1)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: WZ.Space.space1, content: items)
                        .padding(.horizontal, WZ.Space.space1)
                }
                .clipShape(Capsule())
            }
            trailing()
        }
        .frame(height: WZ.Space.space10)
        .padding(WZ.Space.space1)
        .floatingGlass(in: Capsule())
    }
}

extension PickerBar where Trailing == EmptyView {
    init(@ViewBuilder items: @escaping () -> Items) {
        self.items = items
        self.trailing = { EmptyView() }
    }
}

struct PickerBarButton<Label: View>: View {
    let label: String
    let selected: Bool
    let action: () -> Void
    @ViewBuilder let content: () -> Label
    @Environment(\.theme) private var theme

    var body: some View {
        Button(action: action) {
            content()
                .frame(minWidth: WZ.Space.space9, minHeight: WZ.Space.space9)
                .background(selected ? theme.textPrimary.opacity(0.2) : .clear, in: Capsule())
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .foregroundStyle(theme.textPrimary)
        .accessibilityLabel(label)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

private struct SectionTops: PreferenceKey {
    static let defaultValue: [String: CGFloat] = [:]
    static func reduce(value: inout [String: CGFloat], nextValue: () -> [String: CGFloat]) {
        value.merge(nextValue()) { $1 }
    }
}

private extension View {
    func sectionTop(_ id: String) -> some View {
        background(GeometryReader { geometry in
            Color.clear.preference(key: SectionTops.self, value: [id: geometry.frame(in: .named("pickerGrid")).minY])
        })
    }

    func trackingSection(order: [String], active: Binding<String?>) -> some View {
        coordinateSpace(name: "pickerGrid")
            .onPreferenceChange(SectionTops.self) { tops in
                let reached = order.filter { (tops[$0] ?? .infinity) <= WZ.Space.space2 }
                active.wrappedValue = reached.last ?? order.first
            }
    }
}

struct EmojiGrid: View {
    let packs: [ImagePack]
    var unicodeOnly = false
    var search: String? = nil
    var onBackspace: (() -> Void)? = nil
    let onPick: (String, PackImage?) -> Void

    @Environment(\.theme) private var theme
    @EnvironmentObject private var recentEmoji: RecentEmoji
    @State private var ownSearch = ""
    @State private var activeSection: String?
    @State private var searchResults: [Emoji] = []

    private var inPanel: Bool { search != nil }
    private var query: String { search ?? ownSearch }
    private var customEmoji: [PackImage] { packs.flatMap { $0.images.filter(\.isEmoticon) } }
    private var emojiPacks: [ImagePack] {
        packs.compactMap { pack in
            let images = pack.images.filter(\.isEmoticon)
            return images.isEmpty ? nil : ImagePack(id: pack.id, name: pack.name, avatarUrl: pack.avatarUrl, images: images)
        }
    }
    private var recentEntries: [RecentEmoji.Entry] { recentEmoji.entries.filter { !unicodeOnly || $0.url == nil } }
    private let columns = [GridItem(.adaptive(minimum: 44), spacing: WZ.Space.space2)]

    private var sectionOrder: [String] {
        (recentEntries.isEmpty ? [] : ["recent"]) + emojiPacks.map { "p\($0.id)" } + Emoji.groups.map { "g\($0.index)" }
    }

    var body: some View {
        VStack(spacing: WZ.Space.space0) {
            if !inPanel { SearchBar(text: $ownSearch, prompt: "composer.searchEmoji") }
            ScrollViewReader { proxy in
                VStack(spacing: WZ.Space.space0) {
                ScrollView {
                    LazyVGrid(columns: columns, spacing: WZ.Space.space2, pinnedViews: inPanel ? [] : .sectionHeaders) {
                        if query.isEmpty {
                            if !recentEntries.isEmpty {
                                section("composer.recentEmoji", id: "recent") {
                                    ForEach(recentEntries, id: \.emoji) { entry in
                                        if let url = entry.url {
                                            customCell(PackImage(shortcode: entry.label ?? entry.emoji.trimmingCharacters(in: [":"]), url: url,
                                                             emoticon: true, sticker: false))
                                        } else {
                                            cell(entry.emoji)
                                        }
                                    }
                                }
                            }
                            if inPanel {
                                ForEach(emojiPacks) { pack in
                                    section(LocalizedStringKey(pack.name), id: "p\(pack.id)") {
                                        ForEach(pack.images) { image in customCell(image) }
                                    }
                                }
                            } else if !customEmoji.isEmpty {
                                section("composer.customEmoji", id: "custom") {
                                    ForEach(customEmoji) { image in customCell(image) }
                                }
                            }
                            ForEach(Emoji.groups, id: \.index) { group in
                                section(LocalizedStringKey(group.name), id: "g\(group.index)") {
                                    ForEach(Emoji.all.filter { $0.g == group.index }) { emoji in cell(emoji.u) }
                                }
                            }
                        } else {
                            let custom = customEmoji.filter { $0.shortcode.localizedCaseInsensitiveContains(query) }
                            ForEach(custom) { image in customCell(image) }
                            ForEach(searchResults) { emoji in cell(emoji.u) }
                            if custom.isEmpty && searchResults.isEmpty {
                                Section {} header: {
                                    Text(String(localized: "composer.noEmojiFound"))
                                        .foregroundStyle(theme.textMuted)
                                        .frame(maxWidth: .infinity)
                                        .padding(.top, WZ.Space.space8)
                                }
                            }
                        }
                    }
                    .padding(.horizontal, WZ.Space.space4)
                    .padding(.bottom, inPanel ? WZ.Space.space2 : WZ.Space.space7)
                }
                .trackingSection(order: sectionOrder, active: $activeSection)
                .safeAreaInset(edge: .bottom) {
                    if inPanel {
                        if query.isEmpty { navBar(proxy) }
                    } else if query.isEmpty {
                        groupBar(proxy)
                    }
                }
                }
            }
        }
        .onChange(of: query, initial: true) { _, text in
            searchResults = text.isEmpty ? [] : Emoji.search(text)
        }
    }

    private func navBar(_ proxy: ScrollViewProxy) -> some View {
        PickerBar {
            if !recentEntries.isEmpty {
                navButton("recent", label: String(localized: "composer.recentEmoji"), proxy) {
                    Icon("clock", size: WZ.SizeIcon.md)
                }
            }
            ForEach(emojiPacks) { pack in
                navButton("p\(pack.id)", label: pack.name, proxy) {
                    PackThumb(url: pack.avatarUrl ?? pack.images[0].url)
                        .frame(width: WZ.SizeIcon.lg, height: WZ.SizeIcon.lg)
                }
            }
            ForEach(Emoji.groups, id: \.index) { group in
                navButton("g\(group.index)", label: group.name, proxy) {
                    Icon(group.icon, size: WZ.SizeIcon.md)
                }
            }
        } trailing: {
            if let onBackspace {
                Rectangle()
                    .fill(theme.border)
                    .frame(width: 1, height: WZ.Space.space6)
                Button(action: onBackspace) {
                    Image("ph-backspace-regular")
                        .font(.system(size: WZ.SizeIcon.md))
                        .frame(width: WZ.Space.space10, height: WZ.Space.space10)
                        .contentShape(Rectangle())
                }
                .buttonRepeatBehavior(.enabled)
                .foregroundStyle(theme.textPrimary)
                .accessibilityLabel(String(localized: "common.delete"))
            }
        }
        .padding(.horizontal, WZ.Space.space4)
        .padding(.bottom, WZ.Space.space3)
    }

    private func navButton<Label: View>(_ id: String, label: String, _ proxy: ScrollViewProxy,
                                        @ViewBuilder content: @escaping () -> Label) -> some View {
        PickerBarButton(label: label, selected: activeSection == id, action: {
            withAnimation { proxy.scrollTo(id, anchor: .top) }
        }, content: content)
    }

    private func groupBar(_ proxy: ScrollViewProxy) -> some View {
        HStack {
            ForEach(Emoji.groups, id: \.index) { group in
                Button {
                    withAnimation { proxy.scrollTo("g\(group.index)", anchor: .top) }
                } label: {
                    Icon(group.icon, size: WZ.SizeIcon.md)
                        .frame(maxWidth: .infinity, minHeight: WZ.Space.space9)
                }
                .foregroundStyle(theme.textMuted)
                .accessibilityLabel(group.name)
            }
        }
        .padding(.horizontal, WZ.Space.space4)
        .floatingGlass(in: Capsule())
        .padding(.horizontal, WZ.Space.space5)
        .padding(.bottom, WZ.Space.space2)
    }

    private func section<Content: View>(_ title: LocalizedStringKey, id: String,
                                        @ViewBuilder content: () -> Content) -> some View {
        Section {
            content()
        } header: {
            Text(title)
                .font(.wizard(WZ.FontSize.sm, .semibold))
                .foregroundStyle(theme.textMuted)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, WZ.Space.space3)
                .background(inPanel ? Color.clear : theme.bgSecondary)
                .id(id)
                .sectionTop(id)
        }
    }

    private func cell(_ emoji: String) -> some View {
        Button {
            recentEmoji.use(emoji, label: Emoji.label(of: emoji))
            onPick(emoji, nil)
        } label: {
            Text(emoji).font(.system(size: WZ.SizeIcon.xl)).frame(width: WZ.Space.space10, height: WZ.Space.space10)
        }
        .buttonStyle(.plain)
    }

    private func customCell(_ image: PackImage) -> some View {
        Button {
            recentEmoji.use(":\(image.shortcode):", label: image.shortcode, url: image.url)
            onPick(":\(image.shortcode):", image)
        } label: {
            PackThumb(url: image.url).frame(width: WZ.Space.space9, height: WZ.Space.space9).frame(width: WZ.Space.space10, height: WZ.Space.space10)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(image.shortcode)
    }
}

private struct StickerGrid: View {
    let packs: [ImagePack]
    let loading: Bool
    var search: String? = nil
    let onPick: (PackImage) -> Void
    @Environment(\.theme) private var theme
    @State private var ownSearch = ""
    @State private var activeSection: String?

    private var inPanel: Bool { search != nil }
    private var query: String { search ?? ownSearch }

    private var stickerPacks: [ImagePack] {
        packs.compactMap { pack in
            let images = pack.images.filter {
                $0.isSticker && (query.isEmpty || $0.shortcode.localizedCaseInsensitiveContains(query)
                                 || $0.text.localizedCaseInsensitiveContains(query))
            }
            return images.isEmpty ? nil : ImagePack(id: pack.id, name: pack.name, avatarUrl: pack.avatarUrl, images: images)
        }
    }

    var body: some View {
        VStack(spacing: WZ.Space.space0) {
            if !inPanel { SearchBar(text: $ownSearch, prompt: "composer.searchStickers") }
            if stickerPacks.isEmpty && loading {
                ProgressView(String(localized: "composer.loadingStickers"))
                    .tint(theme.accent)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if stickerPacks.isEmpty && packs.contains(where: { $0.images.contains(where: \.isSticker) }) {
                Text(String(localized: "composer.noResults"))
                    .foregroundStyle(theme.textMuted)
                    .padding(.top, WZ.Space.space8)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            } else if stickerPacks.isEmpty {
                ContentUnavailableView(String(localized: "composer.noStickers"), image: "ph-smiley-regular",
                                       description: Text(String(localized: "composer.noPackImagesHint")))
            } else {
                ScrollViewReader { proxy in
                    VStack(spacing: WZ.Space.space0) {
                    ScrollView {
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 84), spacing: WZ.Space.space4)], spacing: WZ.Space.space4,
                                  pinnedViews: inPanel ? [] : .sectionHeaders) {
                            ForEach(stickerPacks) { pack in
                                Section {
                                    ForEach(pack.images) { sticker in
                                        Button { onPick(sticker) } label: {
                                            PackThumb(url: sticker.url, animated: true).frame(width: WZ.SizeAvatar.xl, height: WZ.SizeAvatar.xl)
                                        }
                                        .buttonStyle(.plain)
                                        .accessibilityLabel(sticker.text)
                                    }
                                } header: {
                                    Text(pack.name)
                                        .font(.wizard(WZ.FontSize.sm, .semibold))
                                        .foregroundStyle(theme.textMuted)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                        .padding(.vertical, WZ.Space.space3)
                                        .background(inPanel ? Color.clear : theme.bgSecondary)
                                        .id(pack.id)
                                        .sectionTop(pack.id)
                                }
                            }
                        }
                        .padding(.horizontal, WZ.Space.space5)
                    }
                    .trackingSection(order: stickerPacks.map(\.id), active: $activeSection)
                    .safeAreaInset(edge: .bottom) {
                    if inPanel && !stickerPacks.isEmpty && query.isEmpty {
                            PickerBar {
                                ForEach(stickerPacks) { pack in
                                    PickerBarButton(label: pack.name, selected: activeSection == pack.id, action: {
                                        withAnimation { proxy.scrollTo(pack.id, anchor: .top) }
                                    }) {
                                        PackThumb(url: pack.avatarUrl ?? pack.images[0].url)
                                            .frame(width: WZ.SizeIcon.lg, height: WZ.SizeIcon.lg)
                                    }
                                }
                            }
                            .padding(.horizontal, WZ.Space.space4)
                            .padding(.bottom, WZ.Space.space3)
                    }
                    }
                    }
                }
            }
        }
    }
}

struct PackThumb: View {
    let url: String
    var animated = false
    @Environment(\.mediaLoader) private var mediaLoader
    @Environment(\.theme) private var theme
    @EnvironmentObject private var prefs: AppPreferences
    @State private var image: UIImage?

    private var animates: Bool { animated || prefs.autoplayGifs }

    var body: some View {
        Group {
            if let image, image.images != nil {
                AnimatedImageView(image: image, contentMode: .scaleAspectFit)
                    .allowsHitTesting(false)
            } else if let image {
                Image(uiImage: image).resizable().scaledToFit()
            } else {
                theme.fill
            }
        }
        .contentShape(Rectangle())
        .clipShape(RoundedRectangle(cornerRadius: WZ.Radius.md, style: .continuous))
        .task(id: "\(url)|\(animates)") {
            image = await mediaLoader?.thumbnail(url, size: 160)
            guard animates, let full = await mediaLoader?.image(for: .object(["url": .string(url)]), thumbnailSize: nil, animated: true),
                  full.images != nil else { return }
            image = full
        }
    }
}

struct SearchBar: View {
    @Binding var text: String
    let prompt: LocalizedStringKey
    var inset = true
    var autoFocus = false
    var loading = false
    @Environment(\.theme) private var theme
    @FocusState private var focused: Bool

    var body: some View {
        HStack(spacing: WZ.Space.space3) {
            Image("ph-magnifying-glass-regular")
                .foregroundStyle(theme.textMuted)
                .opacity(loading ? 0 : 1)
                .overlay { if loading { ProgressView().controlSize(.small).tint(theme.textMuted) } }
            TextField("", text: $text, prompt: Text(prompt).foregroundColor(theme.textMuted))
                .font(.wizard(WZ.FontSize.lg))
                .foregroundStyle(theme.textPrimary)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .focused($focused)
            if !text.isEmpty {
                Button { text = "" } label: { Image("ph-x-circle-regular") }
                    .foregroundStyle(theme.textMuted)
                    .accessibilityLabel(String(localized: "common.clear"))
            }
        }
        .padding(.horizontal, WZ.Space.space4)
        .frame(height: inset ? WZ.Space.space10 : WZ.Space.space11)
        .background {
            if inset {
                RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous).fill(theme.fill)
            } else {
                Capsule().fill(.clear).floatingGlass(in: Capsule())
            }
        }
        .padding(.horizontal, inset ? WZ.Space.space5 : 0)
        .padding(.vertical, inset ? WZ.Space.space4 : 0)
        .onAppear { if autoFocus { focused = true } }
    }
}

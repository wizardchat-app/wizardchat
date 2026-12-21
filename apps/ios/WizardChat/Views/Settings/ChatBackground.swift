import PhotosUI
import SwiftUI
import WizardChatCore

struct ChatBackgroundView: View {
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.theme) private var theme

    var body: some View {
        ChatBackgroundFill(style: prefs.chatBackground, image: prefs.chatBackgroundImage, dim: prefs.chatBackgroundDim,
                           pattern: prefs.chatBackgroundPattern)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

private struct ChatBackgroundFill: View {
    let style: ChatBackgroundStyle
    let image: UIImage?
    let dim: Double
    let pattern: Double
    var hatScale: CGFloat = 1
    @Environment(\.theme) private var theme

    var body: some View {
        ZStack {
            theme.bgSecondary
            switch style {
            case .default:
                EmptyView()
            case .hats:
                HatPattern(color: theme.textMuted.opacity(pattern), scale: hatScale)
            case .photo:
                if let image {
                    GeometryReader { geo in
                        Image(uiImage: image)
                            .resizable()
                            .scaledToFill()
                            .frame(width: geo.size.width, height: geo.size.height)
                            .clipped()
                    }
                    theme.bgSecondary.opacity(dim)
                }
            }
        }
    }
}

private struct HatPattern: View {
    let color: Color
    var scale: CGFloat = 1

    var body: some View {
        Canvas { context, size in
            let hat = 32 * scale
            let alongX = 40 * scale
            let alongY = 22 * scale
            let lineGap = 70 * scale
            let columns = Int(size.width / alongX) + 2
            for column in -1...columns {
                let x = CGFloat(column) * alongX
                let rise = CGFloat(column) * alongY
                let first = Int(((rise - hat) / lineGap).rounded(.down))
                let last = Int(((size.height + rise) / lineGap).rounded(.up))
                for line in first...last {
                    let rect = CGRect(x: x, y: CGFloat(line) * lineGap - rise, width: hat, height: hat)
                    context.fill(Path(PlaceholderAvatar.markPath(in: rect)), with: .color(color))
                }
            }
        }
    }
}

private struct HatMark: Shape {
    func path(in rect: CGRect) -> Path { Path(PlaceholderAvatar.markPath(in: rect)) }
}

@Observable
final class ChatBackgroundPicker {
    var picking = false
    var picked: PhotosPickerItem?
    var previewing: PreviewSource?
    var error: String?
}

struct ChatBackgroundSection: View {
    let picker: ChatBackgroundPicker
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.theme) private var theme

    var body: some View {
        SettingsSection(title: "settings.appearance.chatBackground", status: picker.error.map { ($0, true) }) {
            HStack(alignment: .top, spacing: WZ.Space.space5) {
                tile(.default, "settings.appearance.chatBackgroundDefault")
                tile(.hats, "settings.appearance.chatBackgroundHats")
                tile(.photo, "settings.appearance.chatBackgroundPhoto")
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, WZ.Space.space4)
            .alignmentGuide(.listRowSeparatorLeading) { $0[.leading] }

            if prefs.chatBackground != .default {
                Button(String(localized: "settings.appearance.chatBackgroundAdjust")) { openPreview(prefs.chatBackground) }
                    .foregroundStyle(theme.control)
            }
            if prefs.chatBackground == .photo, prefs.chatBackgroundImage != nil {
                Button(String(localized: "settings.appearance.chatBackgroundChoosePhoto")) { picker.picking = true }
                    .foregroundStyle(theme.control)
                Button(String(localized: "settings.appearance.chatBackgroundRemovePhoto"), role: .destructive) {
                    prefs.removeChatBackgroundPhoto()
                }
                .foregroundStyle(theme.danger)
            }
        }
    }

    private func openPreview(_ style: ChatBackgroundStyle) {
        guard style != .default else { return }
        picker.previewing = PreviewSource(style: style, image: style == .photo ? prefs.chatBackgroundImage : nil, isNew: false)
    }

    private func tile(_ style: ChatBackgroundStyle, _ label: String.LocalizationValue) -> some View {
        let selected = prefs.chatBackground == style
        return Button {
            if style == .photo && prefs.chatBackgroundImage == nil {
                picker.picking = true
            } else if !selected {
                prefs.chatBackground = style
            } else {
                openPreview(style)
            }
        } label: {
            VStack(spacing: WZ.Space.space3) {
                ChatBackgroundFill(style: style, image: prefs.chatBackgroundImage, dim: prefs.chatBackgroundDim,
                                   pattern: prefs.chatBackgroundPattern, hatScale: 0.45)
                    .overlay {
                        if style == .photo && prefs.chatBackgroundImage == nil {
                            Image("ph-image-regular")
                                .font(.system(size: WZ.SizeIcon.lg))
                                .foregroundStyle(theme.textMuted)
                        }
                    }
                    .frame(width: 72, height: 120)
                    .clipShape(RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
                    .overlay {
                        RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous)
                            .strokeBorder(selected ? theme.accent : theme.border, lineWidth: selected ? 2.5 : 1)
                    }
                Text(String(localized: label))
                    .font(.wizard(WZ.FontSize.sm, selected ? .semibold : .regular))
                    .foregroundStyle(selected ? theme.textPrimary : theme.textMuted)
            }
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

struct PreviewSource: Identifiable {
    let id = UUID()
    let style: ChatBackgroundStyle
    let image: UIImage?
    let isNew: Bool
}

struct PreviewResult {
    let image: UIImage?
    let dim: Double
    let pattern: Double
}

private struct ChatBackgroundPreview: View {
    let source: PreviewSource
    let onDone: (PreviewResult?) -> Void

    @Environment(\.theme) private var theme
    @Environment(\.displayScale) private var displayScale
    @State private var dim: Double
    @State private var pattern: Double
    @State private var zoom: CGFloat = 1
    @State private var lastZoom: CGFloat = 1
    @State private var offset: CGSize = .zero
    @State private var lastOffset: CGSize = .zero
    @State private var screen: CGSize = .zero

    init(source: PreviewSource, dim: Double, pattern: Double, onDone: @escaping (PreviewResult?) -> Void) {
        self.source = source
        self.onDone = onDone
        _dim = State(initialValue: dim)
        _pattern = State(initialValue: pattern)
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: WZ.Space.space0) {
                ChatPreview()
                    .padding(.top, WZ.Space.space4)
                Spacer()
                if source.style != .default {
                    VStack(spacing: WZ.Space.space4) {
                        if source.image != nil {
                            Text(String(localized: "settings.appearance.chatBackgroundHint"))
                                .font(.wizard(WZ.FontSize.sm, .medium))
                                .foregroundStyle(theme.textPrimary)
                                .padding(.horizontal, WZ.Space.space5)
                                .padding(.vertical, WZ.Space.space3)
                                .background(.ultraThinMaterial, in: Capsule())
                        }
                        controls
                            .padding(.horizontal, WZ.Space.space6)
                            .padding(.vertical, WZ.Space.space5)
                            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                    }
                    .padding(.horizontal, WZ.Space.space6)
                    .padding(.bottom, WZ.Space.space4)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background {
                GeometryReader { geo in
                    background(screen: geo.size)
                        .onAppear { screen = geo.size }
                        .onChange(of: geo.size) { _, size in screen = size }
                }
                .ignoresSafeArea()
            }
            .navigationTitle(String(localized: "settings.appearance.chatBackgroundPreview"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { onDone(nil) } label: { Image(systemName: "xmark") }
                        .accessibilityLabel(String(localized: "common.cancel"))
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button { onDone(result(screen: screen)) } label: { Image(systemName: "checkmark") }
                        .accessibilityLabel(String(localized: "common.done"))
                }
            }
            .tint(theme.control)
        }
    }

    @ViewBuilder
    private func background(screen: CGSize) -> some View {
        ZStack {
            theme.bgSecondary
            if let image = source.image {
                let base = max(screen.width / image.size.width, screen.height / image.size.height)
                Image(uiImage: image)
                    .resizable()
                    .frame(width: image.size.width * base * zoom, height: image.size.height * base * zoom)
                    .offset(offset)
                theme.bgSecondary.opacity(dim)
            } else if source.style == .hats {
                HatPattern(color: theme.textMuted.opacity(pattern))
            }
        }
        .frame(width: screen.width, height: screen.height)
        .clipped()
        .contentShape(Rectangle())
        .gesture(source.image == nil ? nil : adjustGesture(screen: screen))
    }

    @ViewBuilder
    private var controls: some View {
        if source.image != nil {
            Slider(value: Binding(get: { 0.8 - dim }, set: { dim = 0.8 - $0 }), in: 0...0.8) {
                Text(String(localized: "settings.appearance.chatBackgroundDim"))
            } minimumValueLabel: {
                Image(systemName: "sun.min")
            } maximumValueLabel: {
                Image(systemName: "sun.max")
            }
            .tint(theme.accent)
            .foregroundStyle(theme.textSecondary)
        } else {
            Slider(value: $pattern, in: 0.04...0.3) {
                Text(String(localized: "settings.appearance.chatBackgroundPattern"))
            } minimumValueLabel: {
                HatMark().frame(width: 20, height: 20).opacity(0.3)
            } maximumValueLabel: {
                HatMark().frame(width: 20, height: 20).opacity(1)
            }
            .tint(theme.accent)
            .foregroundStyle(theme.textSecondary)
        }
    }

    private func adjustGesture(screen: CGSize) -> some Gesture {
        SimultaneousGesture(
            MagnifyGesture()
                .onChanged { value in
                    zoom = min(max(lastZoom * value.magnification, 1), 6)
                    offset = clamp(offset, screen: screen)
                }
                .onEnded { _ in
                    lastZoom = zoom
                    lastOffset = offset
                },
            DragGesture()
                .onChanged { value in
                    offset = clamp(CGSize(width: lastOffset.width + value.translation.width,
                                          height: lastOffset.height + value.translation.height), screen: screen)
                }
                .onEnded { _ in lastOffset = offset }
        )
    }

    private func clamp(_ proposed: CGSize, screen: CGSize) -> CGSize {
        guard let image = source.image else { return .zero }
        let base = max(screen.width / image.size.width, screen.height / image.size.height)
        let maxX = (image.size.width * base * zoom - screen.width) / 2
        let maxY = (image.size.height * base * zoom - screen.height) / 2
        return CGSize(width: min(max(proposed.width, -maxX), maxX), height: min(max(proposed.height, -maxY), maxY))
    }

    private func result(screen: CGSize) -> PreviewResult {
        guard let image = source.image, source.isNew || zoom != 1 || offset != .zero else {
            return PreviewResult(image: nil, dim: dim, pattern: pattern)
        }
        return PreviewResult(image: render(image, screen: screen), dim: dim, pattern: pattern)
    }

    private func render(_ image: UIImage, screen: CGSize) -> UIImage {
        let scale = max(screen.width / image.size.width, screen.height / image.size.height) * zoom
        let shown = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        let crop = CGRect(x: (shown.width / 2 - screen.width / 2 - offset.width) / scale,
                          y: (shown.height / 2 - screen.height / 2 - offset.height) / scale,
                          width: screen.width / scale, height: screen.height / scale)
        let outputHeight = min(screen.height * displayScale, 2400)
        let output = CGSize(width: (outputHeight * screen.width / screen.height).rounded(), height: outputHeight.rounded())
        let k = output.width / crop.width
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        return UIGraphicsImageRenderer(size: output, format: format).image { _ in
            image.draw(in: CGRect(x: -crop.minX * k, y: -crop.minY * k, width: image.size.width * k, height: image.size.height * k))
        }
    }
}

// On the page, not the section: a list copies a section's modifiers onto each row, and the picker closes again
struct ChatBackgroundPickers: ViewModifier {
    @Bindable var picker: ChatBackgroundPicker
    @EnvironmentObject private var prefs: AppPreferences

    func body(content: Content) -> some View {
        content
            .photosPicker(isPresented: $picker.picking, selection: $picker.picked, matching: .images)
            .onChange(of: picker.picked) { _, item in
                guard let item else { return }
                picker.picked = nil
                Task {
                    guard let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) else { return }
                    picker.previewing = PreviewSource(style: .photo, image: image, isNew: true)
                }
            }
            .fullScreenCover(item: $picker.previewing) { source in
                ChatBackgroundPreview(source: source, dim: prefs.chatBackgroundDim, pattern: prefs.chatBackgroundPattern) { result in
                    picker.previewing = nil
                    guard let result else { return }
                    apply(result, source: source)
                }
            }
    }

    private func apply(_ result: PreviewResult, source: PreviewSource) {
        do {
            if let image = result.image { try prefs.setChatBackgroundPhoto(image) }
            if source.style == .photo { prefs.chatBackgroundDim = result.dim }
            if source.style == .hats { prefs.chatBackgroundPattern = result.pattern }
            prefs.chatBackground = source.style
            picker.error = nil
        } catch {
            picker.error = L10n.format("settings.appearance.chatBackgroundSaveFailed", error.localizedDescription)
        }
    }
}

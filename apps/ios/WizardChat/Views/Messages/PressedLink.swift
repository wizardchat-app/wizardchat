import SwiftUI

/// Where a message's web links are on screen, so a long press can tell which one it hit
final class LinkFrames {
    struct Frame: Equatable {
        let rect: CGRect
        let url: URL
    }

    var frames: [UUID: [Frame]] = [:]

    func link(at point: CGPoint) -> URL? {
        frames.values.joined().first { $0.rect.contains(point) }?.url
    }
}

extension EnvironmentValues {
    @Entry var linkFrames: LinkFrames?
}

private struct WebLinkAttribute: TextAttribute {
    let url: URL
}

private struct InlineCodeAttribute: TextAttribute {}

extension MessageText {
    static func text(_ attributed: AttributedString) -> Text {
        attributed.runs[\.link, \.inlinePresentationIntent].reduce(Text(verbatim: "")) { text, run in
            var part = Text(AttributedString(attributed[run.2]))
            if run.1?.contains(.code) == true { part = part.customAttribute(InlineCodeAttribute()) }
            guard let url = run.0, RoomLinks.isWeb(url) else { return text + part }
            return text + part.customAttribute(WebLinkAttribute(url: url))
        }
    }
}

extension View {
    @ViewBuilder
    func boxesInlineCode(_ hasCode: Bool, fill: Color, border: Color) -> some View {
        if hasCode {
            backgroundPreferenceValue(Text.LayoutKey.self) { layouts in
                GeometryReader { geometry in
                    ForEach(Array(inlineCodeBoxes(layouts, in: geometry).enumerated()), id: \.offset) { _, box in
                        RoundedRectangle(cornerRadius: WZ.Radius.sm, style: .continuous)
                            .fill(fill)
                            .strokeBorder(border, lineWidth: 1)
                            .frame(width: box.width, height: box.height)
                            .offset(x: box.minX, y: box.minY)
                    }
                }
            }
        } else {
            self
        }
    }

    func tracksLinks(_ hasLinks: Bool) -> some View {
        modifier(LinkTracker(hasLinks: hasLinks))
    }
}

private func inlineCodeBoxes(_ layouts: Text.LayoutKey.Value, in geometry: GeometryProxy) -> [CGRect] {
    layouts.flatMap { anchored in
        let origin = geometry[anchored.origin]
        return anchored.layout.flatMap { line in
            var boxes: [CGRect] = []
            var continues = false
            for run in line {
                guard run[InlineCodeAttribute.self] != nil else { continues = false; continue }
                let rect = run.typographicBounds.rect.offsetBy(dx: origin.x, dy: origin.y)
                if continues, let last = boxes.last { boxes[boxes.count - 1] = last.union(rect) } else { boxes.append(rect) }
                continues = true
            }
            return boxes.map { $0.intersection(CGRect(x: 0, y: $0.minY, width: geometry.size.width, height: $0.height)) }
        }
    }
}

private struct LinkTracker: ViewModifier {
    let hasLinks: Bool
    @Environment(\.linkFrames) private var linkFrames
    @State private var id = UUID()

    func body(content: Content) -> some View {
        if hasLinks, let linkFrames {
            content
                .backgroundPreferenceValue(Text.LayoutKey.self) { layouts in
                    Color.clear.onGeometryChange(for: [LinkFrames.Frame].self) { geometry in
                        Self.frames(layouts, in: geometry)
                    } action: { linkFrames.frames[id] = $0 }
                }
                .onDisappear { linkFrames.frames[id] = nil }
        } else {
            content
        }
    }

    private nonisolated static func frames(_ layouts: Text.LayoutKey.Value, in geometry: GeometryProxy) -> [LinkFrames.Frame] {
        let start = geometry.frame(in: .global).origin
        return layouts.flatMap { anchored in
            let origin = geometry[anchored.origin]
            return anchored.layout.flatMap { line in
                line.compactMap { run in
                    run[WebLinkAttribute.self].map {
                        LinkFrames.Frame(rect: run.typographicBounds.rect.offsetBy(dx: start.x + origin.x, dy: start.y + origin.y), url: $0.url)
                    }
                }
            }
        }
    }
}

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

extension MessageText {
    static func text(_ attributed: AttributedString) -> Text {
        attributed.runs[\.link].reduce(Text(verbatim: "")) { text, run in
            let part = Text(AttributedString(attributed[run.1]))
            guard let url = run.0, RoomLinks.isWeb(url) else { return text + part }
            return text + part.customAttribute(WebLinkAttribute(url: url))
        }
    }
}

extension View {
    func tracksLinks(_ hasLinks: Bool) -> some View {
        modifier(LinkTracker(hasLinks: hasLinks))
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

import SwiftUI

enum TextDirection {
    static func firstStrong(_ text: String) -> LayoutDirection? {
        for scalar in text.unicodeScalars where scalar.properties.isAlphabetic {
            return isRightToLeft(scalar.value) ? .rightToLeft : .leftToRight
        }
        return nil
    }

    private static func isRightToLeft(_ value: UInt32) -> Bool {
        switch value {
        case 0x0590...0x08FF, 0xFB1D...0xFDFF, 0xFE70...0xFEFF, 0x10800...0x10FFF, 0x1E800...0x1EFFF: true
        default: false
        }
    }
}

private struct FillsMessageWidthKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    var fillsMessageWidth: Bool {
        get { self[FillsMessageWidthKey.self] }
        set { self[FillsMessageWidthKey.self] = newValue }
    }
}

private struct ContentDirection: ViewModifier {
    let direction: LayoutDirection?
    @Environment(\.layoutDirection) private var layoutDirection
    @Environment(\.fillsMessageWidth) private var fillsWidth

    func body(content: Content) -> some View {
        if let direction, direction != layoutDirection {
            content
                .multilineTextAlignment(.leading)
                .frame(maxWidth: fillsWidth ? .infinity : nil, alignment: .leading)
                .environment(\.layoutDirection, direction)
        } else {
            content
        }
    }
}

extension View {
    func contentDirection(of text: String) -> some View {
        modifier(ContentDirection(direction: TextDirection.firstStrong(text)))
    }
}

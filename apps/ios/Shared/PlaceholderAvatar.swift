import SwiftUI

enum PlaceholderAvatar {
    enum Style: String, CaseIterable { case hat, letter }

    static let defaultsKey = "avatarPlaceholder"

    static func style(in defaults: UserDefaults?) -> Style {
        defaults?.string(forKey: defaultsKey).flatMap(Style.init(rawValue:)) ?? .hat
    }

    static func colorIndex(id: String?, name: String) -> Int {
        let key = id.flatMap { $0.isEmpty ? nil : $0 } ?? (name.isEmpty ? "?" : name)
        var hash: UInt32 = 0x811c9dc5
        for unit in key.utf16 {
            hash ^= UInt32(unit)
            hash = hash &* 0x01000193
        }
        return Int(hash % 8)
    }

    static func letter(_ name: String) -> String {
        let trimmed = name.drop { $0.isWhitespace || "@#!+".contains($0) }
        guard let first = trimmed.first else { return "?" }
        let upper = String(first).uppercased()
        return upper.count == 1 ? upper : String(first)
    }

    /// The wizard hat's outline as one path, so a single-colour mark has no seams between its polygons
    static let markOutline: [CGPoint] = [
        (0, 280), (100, 230), (200, 70), (300, 0), (260, 75), (300, 230), (400, 280), (300, 320), (100, 320),
    ].map { CGPoint(x: $0.0, y: $0.1 + 40) }

    static func markPath(in rect: CGRect) -> CGPath {
        let scale = min(rect.width, rect.height) / 400
        let path = CGMutablePath()
        path.addLines(between: markOutline.map { CGPoint(x: rect.minX + $0.x * scale, y: rect.minY + $0.y * scale) })
        path.closeSubpath()
        return path
    }
}

struct WizardMark: Shape {
    func path(in rect: CGRect) -> Path {
        Path(PlaceholderAvatar.markPath(in: rect))
    }
}

extension WZ.ThemeColors {
    var avatar: [Color] { [avatarC0, avatarC1, avatarC2, avatarC3, avatarC4, avatarC5, avatarC6, avatarC7] }

    func avatarColor(id: String?, name: String) -> Color {
        avatar[PlaceholderAvatar.colorIndex(id: id, name: name)]
    }
}

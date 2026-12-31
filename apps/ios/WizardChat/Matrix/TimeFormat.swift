import Foundation
import SwiftUI

enum TimeFormat: String, CaseIterable {
    case automatic
    case twelveHour = "12h"
    case twentyFourHour = "24h"

    fileprivate var hourSkeleton: String {
        switch self {
        case .automatic: return "j"
        case .twelveHour: return "h"
        case .twentyFourHour: return "H"
        }
    }
}

extension EnvironmentValues {
    @Entry var timeFormat: TimeFormat = .automatic
}

private enum TimeFormatters {
    private static let lock = NSLock()
    private static var cache: [String: DateFormatter] = [:]

    static func string(_ date: Date, template: String) -> String {
        let locale = Locale.current
        let key = "\(locale.identifier)|\(locale.hourCycle)|\(template)"
        lock.lock()
        defer { lock.unlock() }
        if let formatter = cache[key] { return formatter.string(from: date) }
        let formatter = DateFormatter()
        formatter.locale = locale
        formatter.setLocalizedDateFormatFromTemplate(template)
        cache[key] = formatter
        return formatter.string(from: date)
    }
}

extension Date {
    func timeText(_ format: TimeFormat) -> String {
        TimeFormatters.string(self, template: format.hourSkeleton + "m")
    }

    /// The time today, "Yesterday", the weekday for the last six days, else a short date
    func recentText(_ format: TimeFormat) -> String {
        let calendar = Calendar.current
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: self),
                                           to: calendar.startOfDay(for: .now)).day ?? 0
        switch days {
        case ...0: return timeText(format)
        case 1: return String(localized: "timeline.dateYesterday")
        case 2...6: return TimeFormatters.string(self, template: "EEEE")
        default: return TimeFormatters.string(self, template: "yyMMdd")
        }
    }

    func dateTimeText(_ format: TimeFormat) -> String {
        TimeFormatters.string(self, template: "yMMMd" + format.hourSkeleton + "m")
    }
}

import Combine
import OSLog
import UIKit

@MainActor
enum BlockCapture {
    private static let windows = NSHashTable<UIWindow>.weakObjects()
    private static let log = Logger(subsystem: "org.wizardchat.ios", category: "BlockCapture")
    private static var subscriptions: Set<AnyCancellable> = []

    static func start(_ prefs: AppPreferences) {
        NotificationCenter.default.publisher(for: UIWindow.didBecomeVisibleNotification)
            .compactMap { $0.object as? UIWindow }
            .filter { !($0 is AppSwitcherCover.Window) }
            .sink { window in
                windows.add(window)
                apply(prefs.blockCapture, to: window)
            }
            .store(in: &subscriptions)
        prefs.$blockCapture.dropFirst().removeDuplicates()
            .sink { on in windows.allObjects.forEach { apply(on, to: $0) } }
            .store(in: &subscriptions)
    }

    // iOS has no API for this, but a password field protects its text layer, so the window's layer briefly stands in for it
    private static func apply(_ on: Bool, to window: UIWindow) {
        let field = UITextField()
        guard class_getInstanceVariable(UIView.self, "_layer") != nil,
              let canvas = field.subviews.first(where: { NSStringFromClass(type(of: $0)).contains("CanvasView") })
        else {
            log.error("can't block screen capture on this iOS version")
            return
        }
        let own = canvas.layer
        canvas.setValue(window.layer, forKey: "layer")
        field.isSecureTextEntry = !on
        field.isSecureTextEntry = on
        canvas.setValue(own, forKey: "layer")
    }
}

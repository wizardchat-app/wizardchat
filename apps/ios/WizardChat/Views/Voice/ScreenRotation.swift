import UIKit

@MainActor
final class ScreenRotation: ObservableObject {
    static let shared = ScreenRotation()

    @Published private(set) var expanded = false
    private var watching = false
    private var covered = false
    private var forced: UIInterfaceOrientationMask?
    private var observer: NSObjectProtocol?
    private var retryTask: Task<Void, Never>?

    var allowed: UIInterfaceOrientationMask {
        watching && !covered ? forced ?? .allButUpsideDown : .portrait
    }

    func update(watching: Bool, covered: Bool) {
        guard watching != self.watching || covered != self.covered else { return }
        if watching != self.watching { observeDevice(watching) }
        self.watching = watching
        self.covered = covered
        if !watching {
            if expanded { expanded = false }
            forced = nil
        }
        apply(!watching || covered ? .portrait : expanded ? .landscape : nil)
    }

    func expand() {
        expanded = true
        forced = UIDevice.current.orientation.isLandscape ? nil : .landscape
        apply(.landscape)
    }

    func collapse() {
        expanded = false
        forced = UIDevice.current.orientation.isLandscape ? .portrait : nil
        apply(.portrait)
    }

    private func observeDevice(_ on: Bool) {
        if on {
            UIDevice.current.beginGeneratingDeviceOrientationNotifications()
            observer = NotificationCenter.default.addObserver(forName: UIDevice.orientationDidChangeNotification, object: nil,
                                                              queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.deviceTurned() }
            }
        } else {
            if let observer { NotificationCenter.default.removeObserver(observer) }
            observer = nil
            UIDevice.current.endGeneratingDeviceOrientationNotifications()
        }
    }

    private func deviceTurned() {
        let device = UIDevice.current.orientation
        if forced == .landscape, device.isLandscape {
            forced = nil
            apply(nil)
        } else if forced != .landscape, device == .portrait {
            if expanded { expanded = false }
            forced = nil
            apply(nil)
        }
    }

    private var held: UIInterfaceOrientationMask? {
        switch UIDevice.current.orientation {
        case .landscapeLeft: .landscapeRight
        case .landscapeRight: .landscapeLeft
        default: nil
        }
    }

    private func apply(_ target: UIInterfaceOrientationMask?, retries: Int = 5) {
        retryTask?.cancel()
        let target = target ?? held
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            for window in scene.windows {
                var controller = window.rootViewController
                while let current = controller {
                    current.setNeedsUpdateOfSupportedInterfaceOrientations()
                    controller = current.presentedViewController
                }
            }
            if let target {
                scene.requestGeometryUpdate(.iOS(interfaceOrientations: target)) { [weak self] _ in
                    Task { @MainActor in self?.retry(target, retries: retries) }
                }
            }
        }
    }

    // iOS refuses to turn while a navigation transition is running
    private func retry(_ target: UIInterfaceOrientationMask, retries: Int) {
        guard retries > 0 else { return }
        retryTask?.cancel()
        retryTask = Task {
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled, !allowed.isDisjoint(with: target) else { return }
            apply(target.isSubset(of: .landscape) && !expanded ? held : target, retries: retries - 1)
        }
    }
}

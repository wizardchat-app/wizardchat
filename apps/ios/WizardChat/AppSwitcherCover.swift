import Combine
import SwiftUI
import UIKit

@MainActor
enum AppSwitcherCover {
    final class Window: UIWindow {}

    private static var covers: [ObjectIdentifier: (window: Window, previous: UIWindow?)] = [:]
    private static var subscriptions: Set<AnyCancellable> = []

    static func start(_ prefs: AppPreferences) {
        // The app switcher shows the live app before it reaches the background
        on(UIScene.willDeactivateNotification) { if prefs.blockCapture { show(in: $0, prefs) } }
        on(UIScene.didActivateNotification, hide)
        on(UIScene.didDisconnectNotification, hide)
    }

    private static func on(_ name: Notification.Name, _ action: @escaping (UIWindowScene) -> Void) {
        NotificationCenter.default.publisher(for: name)
            .compactMap { $0.object as? UIWindowScene }
            .sink(receiveValue: action)
            .store(in: &subscriptions)
    }

    private static func show(in scene: UIWindowScene, _ prefs: AppPreferences) {
        guard covers[ObjectIdentifier(scene)] == nil else { return }
        let previous = scene.keyWindow
        let window = Window(windowScene: scene)
        window.windowLevel = .alert + 1
        window.rootViewController = UIHostingController(rootView: CoverView().environmentObject(prefs))
        // The keyboard stays above any window, but closes while another one is key
        UIView.performWithoutAnimation {
            window.makeKeyAndVisible()
            window.layoutIfNeeded()
        }
        covers[ObjectIdentifier(scene)] = (window, previous)
    }

    private static func hide(in scene: UIWindowScene) {
        guard let (window, previous) = covers.removeValue(forKey: ObjectIdentifier(scene)) else { return }
        window.isHidden = true
        previous?.makeKey()
    }
}

private struct CoverView: View {
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.colorScheme) private var systemScheme

    var body: some View {
        let theme = prefs.theme(for: prefs.themeMode.forcedScheme ?? systemScheme)
        ZStack {
            theme.bgPrimary
            WizardLogo(size: WZ.SizeAvatar.xl)
        }
        .ignoresSafeArea()
        .environment(\.theme, theme)
        .preferredColorScheme(prefs.themeMode.forcedScheme)
    }
}

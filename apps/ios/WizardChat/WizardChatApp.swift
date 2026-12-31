import SwiftUI
import UIKit

@main
struct WizardChatApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @StateObject private var session = AppServices.session
    @StateObject private var prefs = AppServices.prefs
    @StateObject private var notifier = AppServices.notifier
    @StateObject private var calls = AppServices.calls
    @StateObject private var recentEmoji = AppServices.recentEmoji
    @StateObject private var gifFavourites = AppServices.gifFavourites
    @StateObject private var verificationRequests = AppServices.verificationRequests
    @StateObject private var presence = AppServices.presence
    @StateObject private var roles = AppServices.roles
    @Environment(\.accessibilityReduceMotion) private var systemReduceMotion
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.scenePhase) private var scenePhase


    init() {
        FontRegistry.registerFonts()
        BlockCapture.start(AppServices.prefs)
        AppSwitcherCover.start(AppServices.prefs)
        if UserDefaults.standard.object(forKey: "mirrorRtl") as? Bool == false {
            UIView.appearance().semanticContentAttribute = .forceLeftToRight
        }
    }

    var body: some Scene {
        WindowGroup {
            ThemedRoot(prefs: prefs) { theme in
            Group {
                switch session.state {
                case .restoring:
                    ZStack {
                        theme.bgPrimary.ignoresSafeArea()
                        WizardLogo(size: WZ.SizeAvatar.xl)
                    }
                    .task { await session.restore() }
                case .loggedOut:
                    WelcomeView()
                case .restoreFailed(let message):
                    VStack(spacing: WZ.Space.space6) {
                        WizardLogo(size: WZ.SizeAvatar.xl)
                        Text("auth.sessionLoadFailed")
                            .font(.wizard(WZ.FontSize.xxl, .bold))
                            .foregroundStyle(theme.textPrimary)
                        Text(message)
                            .font(.wizard(WZ.FontSize.md))
                            .foregroundStyle(theme.textMuted)
                            .multilineTextAlignment(.center)
                        Button("common.retry") { Task { await session.retryRestore() } }
                            .buttonStyle(PrimaryButtonStyle())
                            .frame(maxWidth: WZ.Size.sidebar)
                    }
                    .padding(WZ.Space.space9)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(theme.bgPrimary.ignoresSafeArea())
                case .loggedIn:
                    if let roomList = session.roomList {
                        Group {
                            if session.setupStage != nil {
                                AccountSetup()
                            } else {
                                MainTabView(roomList: roomList, userId: session.userId, prefs: prefs)
                                    .background(CallPictureInPictureSource())
                            }
                        }
                        .id(session.userId)
                        .sheet(item: $verificationRequests.presented) { VerificationSheet(model: $0) }
                    }
                }
            }
            .font(.wizard(WZ.FontSize.lg))
            .textCase(nil)
            .id(dynamicTypeSize)
            .environmentObject(session)
            .environmentObject(prefs)
            .environmentObject(notifier)
            .environmentObject(calls)
            .environmentObject(recentEmoji)
            .environmentObject(gifFavourites)
            .environmentObject(presence)
            .environmentObject(roles)
            .environment(\.mediaLoader, session.media)
            }
            .transaction { transaction in
                if prefs.reducesMotion(systemSetting: systemReduceMotion) {
                    transaction.animation = nil
                    transaction.disablesAnimations = true
                }
            }
            .task(id: session.state == .loggedIn ? session.userId : nil) {
                await AppServices.loginChanged(active: scenePhase == .active)
            }
            .onChange(of: notifier.accountToOpen) { _, _ in AppServices.openNotificationAccount() }
            .onOpenURL { url in
                if url.scheme?.lowercased() == "matrix" { notifier.linkToOpen = url.absoluteString }
            }
        }
        .onChange(of: scenePhase) { _, phase in
            switch phase {
            case .background:
                UIApplication.shared.ignoreSnapshotOnNextApplicationLaunch()
                let work = BackgroundWork("presence")
                Task {
                    await session.applyPresence(prefs.ownPresence(active: false))
                    work.end()
                }
                BackgroundSync.leave()
            case .active:
                BackgroundSync.returnToApp()
                Task {
                    await EmptyNotifications.remove()
                    await session.resumeSync()
                    await session.applyPresence(prefs.ownPresence(active: true))
                }
            default:
                break
            }
        }
        .onChange(of: prefs.presenceOverride) { _, _ in
            Task { await session.applyPresence(prefs.ownPresence(active: scenePhase == .active)) }
        }
    }
}

@MainActor
enum AppServices {
    static let session = MatrixSession()
    static let prefs = AppPreferences()
    static let notifier = MessageNotifier()
    static let calls = CallManager()
    static let recentEmoji = RecentEmoji()
    static let gifFavourites = GifFavourites()
    static let verificationRequests = VerificationRequests()
    static let presence = PresenceStore()
    static let roles = RoleStore()
    private static var startedFor: String?

    static func loginChanged(active: Bool) async {
        let userId = session.state == .loggedIn ? session.userId : nil
        // A call woke the app in the background and already started this account
        if userId != nil, userId == startedFor { return }
        let started = startedFor != nil
        startedFor = userId
        prefs.loadChatBackground(for: session.state == .loggedIn ? session.userId : nil)
        notifier.stop()
        if started {
            calls.stopWatchingIncoming()
            calls.leave()
        }
        recentEmoji.stop()
        gifFavourites.stop()
        verificationRequests.stop()
        MemberDirectory.shared.reset()
        roles.start(session.state == .loggedIn ? session.client : nil)
        prefs.onSyncedSettingsChange = nil
        prefs.stopWatchingSynced()
        guard session.state == .loggedIn, session.client != nil else {
            await presence.start(nil, userId: nil)
            return
        }
        if openNotificationAccount() { return }
        if let client = session.client { gifFavourites.start(client: client) }
        if let roomList = session.roomList {
            roomList.prefs = prefs
            notifier.start(roomList: roomList, prefs: prefs)
        }
        // Before the requests below, which can wait long for the server's rate limit
        if let client = session.client {
            let notifier = notifier
            calls.watchIncoming(client, session: session) { call in notifier.notifyMissedCall(call) }
            recentEmoji.start(client: client)
            verificationRequests.start(client: client)
        }
        if let synced = await session.loadSyncedSettings() {
            prefs.applySynced(synced)
        }
        prefs.onSyncedSettingsChange = { [weak session] settings in
            Task { await session?.saveSyncedSettings(settings) }
        }
        if let client = session.client { prefs.watchSynced(client) }
        await session.applyPresence(prefs.ownPresence(active: active))
        await presence.start(session.client, userId: session.userId)
        await session.applyPresence(prefs.ownPresence(active: active))
    }

    @discardableResult
    static func openNotificationAccount() -> Bool {
        guard let userId = notifier.accountToOpen else { return false }
        guard session.state == .loggedIn, session.userId != userId else {
            if session.userId == userId { notifier.accountToOpen = nil }
            return false
        }
        guard session.accounts.contains(where: { $0.userId == userId }) else {
            notifier.accountToOpen = nil
            return false
        }
        Task { await session.switchAccount(to: userId) }
        return true
    }
}

private struct ThemedRoot<Content: View>: View {
    @ObservedObject var prefs: AppPreferences
    @ViewBuilder let content: (WizardTheme) -> Content
    @Environment(\.colorScheme) private var systemScheme

    var body: some View {
        let theme = prefs.theme(for: prefs.themeMode.forcedScheme ?? systemScheme)
        content(theme)
            .environment(\.theme, theme)
            .environment(\.timeFormat, prefs.timeFormat)
            .environment(\.avatarPlaceholder, prefs.avatarPlaceholder)
            .transformEnvironment(\.layoutDirection) { if !prefs.mirrorRtl { $0 = .leftToRight } }
            .tint(theme.control)
            .toggleStyle(SwitchToggleStyle(tint: theme.accent))
            .preferredColorScheme(prefs.themeMode.forcedScheme)
            .background(theme.bgPrimary.ignoresSafeArea())
            .onChange(of: theme.id, initial: true) { _, id in ShareInbox.saveTheme(id.rawValue) }
            .onChange(of: prefs.avatarPlaceholder, initial: true) { _, style in ShareInbox.saveAvatarPlaceholder(style) }
            .onChange(of: prefs.themedAppIcon && theme.custom == nil ? theme.id.appIcon : nil, initial: true) { _, name in
                guard UIApplication.shared.supportsAlternateIcons,
                      UIApplication.shared.alternateIconName != name else { return }
                UIApplication.shared.setAlternateIconName(name)
            }
    }
}

@MainActor
final class BackgroundWork {
    private var id = UIBackgroundTaskIdentifier.invalid

    init(_ name: String, onExpire: (() async -> Void)? = nil) {
        id = UIApplication.shared.beginBackgroundTask(withName: name) { [weak self] in
            MainActor.assumeIsolated {
                guard let onExpire else {
                    self?.end()
                    return
                }
                Task {
                    await onExpire()
                    self?.end()
                }
            }
        }
    }

    func end() {
        guard id != .invalid else { return }
        UIApplication.shared.endBackgroundTask(id)
        id = .invalid
    }
}

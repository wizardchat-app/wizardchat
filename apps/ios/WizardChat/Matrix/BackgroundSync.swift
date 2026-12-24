import BackgroundTasks
import UIKit
import WizardChatCore

/// Keeps syncing for a short while after leaving the app and now and then in the background, so room keys,
/// tokens and rooms stay current between pushes and the notification extension has less to catch up on.
/// The account's stores are closed whenever nothing needs them in the background: iOS kills an app it
/// suspends while a store is locked.
@MainActor
enum BackgroundSync {
    static let refreshTask = "org.wizardchat.ios.refresh"
    private static let lingerTime: Duration = .seconds(20)
    private static let refreshTime: Duration = .seconds(15)
    private static let refreshInterval: TimeInterval = 15 * 60

    private static var linger: Task<Void, Never>?
    private static var uses: Set<UUID> = []
    private static var closing: Task<Void, Never>?

    private static var storesNeeded: Bool {
        !uses.isEmpty || AppServices.calls.isInCall || UIApplication.shared.applicationState != .background
    }

    static func register() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: refreshTask, using: .main) { task in
            MainActor.assumeIsolated { refresh(task) }
        }
        NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil,
                                               queue: .main) { _ in
            Task { @MainActor in await openStores() }
        }
    }

    static func leave() {
        linger?.cancel()
        schedule()
        linger = Task {
            await use("linger-sync") {
                await AppServices.session.resumeSync()
                try? await Task.sleep(for: lingerTime)
            }
        }
    }

    static func returnToApp() {
        linger?.cancel()
        linger = nil
    }

    /// Runs work that needs the account's stores, open for as long as it takes or iOS allows
    static func use<T>(_ name: String, _ body: () async -> T) async -> T {
        let id = UUID()
        uses.insert(id)
        let work = BackgroundWork(name) {
            uses.remove(id)
            await closeStores(finishSending: false)
        }
        await openStores()
        let result = await body()
        uses.remove(id)
        await closeStores(finishSending: !Task.isCancelled)
        work.end()
        return result
    }

    static func openStores() async {
        guard let client = AppServices.session.client else { return }
        let running = closing
        await resume(client)
        // A pause asked for just before can still reach the core after the resume
        guard let running else { return }
        await running.value
        await resume(client)
    }

    private static func resume(_ client: WizardClient) async {
        while client === AppServices.session.client {
            do {
                return try await client.resume()
            } catch {
                Runtime.log("stores", "couldn't reopen: \(error)", warning: true)
                guard (try? await Task.sleep(for: .milliseconds(500))) != nil else { return }
            }
        }
    }

    private static func closeStores(finishSending: Bool) async {
        guard !storesNeeded, let client = AppServices.session.client else { return }
        let previous = closing
        let task = Task {
            do {
                try await client.pause(finishSending: finishSending)
            } catch {
                Runtime.log("stores", "couldn't close: \(error)", warning: true)
            }
            await previous?.value
        }
        closing = task
        await task.value
        if closing == task { closing = nil }
    }

    private static func schedule() {
        let request = BGAppRefreshTaskRequest(identifier: refreshTask)
        request.earliestBeginDate = Date(timeIntervalSinceNow: refreshInterval)
        try? BGTaskScheduler.shared.submit(request)
    }

    private static func refresh(_ task: BGTask) {
        schedule()
        guard UIApplication.shared.applicationState == .background, !AppServices.calls.isInCall else {
            task.setTaskCompleted(success: true)
            return
        }
        let work = Task {
            await use("refresh") {
                await AppServices.session.restore()
                guard AppServices.session.client != nil else { return }
                await AppServices.session.resumeSync()
                try? await Task.sleep(for: refreshTime)
            }
            task.setTaskCompleted(success: true)
        }
        task.expirationHandler = { work.cancel() }
    }
}

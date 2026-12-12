import BackgroundTasks
import UIKit

/// Keeps syncing for a short while after leaving the app and now and then in the background, so room keys,
/// tokens and rooms stay current between pushes and the notification extension has less to catch up on
@MainActor
enum BackgroundSync {
    static let refreshTask = "org.wizardchat.ios.refresh"
    private static let lingerTime: Duration = .seconds(20)
    private static let refreshTime: Duration = .seconds(15)
    private static let refreshInterval: TimeInterval = 15 * 60

    static weak var session: MatrixSession?
    private static var linger: Task<Void, Never>?
    private static var returned = false

    static func register() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: refreshTask, using: .main) { task in
            MainActor.assumeIsolated { refresh(task) }
        }
    }

    static func leave(keepRunning: @escaping @MainActor () -> Bool) {
        linger?.cancel()
        returned = false
        schedule()
        guard let session else { return }
        let task = Task { @MainActor in
            try? await Task.sleep(for: lingerTime)
            if !returned { await session.pauseSync(keepRunning: keepRunning()) }
        }
        let work = BackgroundWork("linger-sync") { task.cancel() }
        Task { @MainActor in
            await task.value
            work.end()
        }
        linger = task
    }

    static func returnToApp() {
        returned = true
        linger?.cancel()
        linger = nil
    }

    private static func schedule() {
        let request = BGAppRefreshTaskRequest(identifier: refreshTask)
        request.earliestBeginDate = Date(timeIntervalSinceNow: refreshInterval)
        try? BGTaskScheduler.shared.submit(request)
    }

    private static func refresh(_ task: BGTask) {
        schedule()
        guard let session, UIApplication.shared.applicationState == .background, session.syncState != .running
        else {
            task.setTaskCompleted(success: true)
            return
        }
        let work = Task { @MainActor in
            await session.resumeSync()
            try? await Task.sleep(for: refreshTime)
            if UIApplication.shared.applicationState == .background {
                await session.pauseSync(keepRunning: false)
            }
            task.setTaskCompleted(success: true)
        }
        task.expirationHandler = { work.cancel() }
    }
}

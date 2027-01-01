import Foundation

/// How far a newly signed-in account is with its setup; none once it's done
enum SetupStage: String {
    /// Just signed in
    case start
    /// A recovery key is being made and isn't saved yet
    case key
    /// Encryption is set up, the settings are being chosen
    case settings

    private static func storageKey(_ userId: String) -> String { "setupStage::\(userId)" }

    static func read(_ userId: String) -> SetupStage? {
        UserDefaults.standard.string(forKey: storageKey(userId)).flatMap(SetupStage.init(rawValue:))
    }

    static func write(_ stage: SetupStage?, for userId: String) {
        if let stage {
            UserDefaults.standard.set(stage.rawValue, forKey: storageKey(userId))
        } else {
            UserDefaults.standard.removeObject(forKey: storageKey(userId))
        }
    }
}

/// What the user chose instead of confirming this device, per account. Signing in again makes a new device and asks again
enum ConfirmChoice: String, CaseIterable {
    case skipped = "verifySkippedDevice"
    case bannerDismissed = "verificationBannerDismissed"

    private func storageKey(_ userId: String) -> String { "\(rawValue)::\(userId)" }

    func read(_ userId: String, deviceId: String) -> Bool {
        let defaults = UserDefaults.standard
        // Older versions remembered one device for all accounts
        return (defaults.string(forKey: storageKey(userId)) ?? defaults.string(forKey: rawValue)) == deviceId
    }

    func write(_ userId: String, deviceId: String) {
        UserDefaults.standard.set(deviceId, forKey: storageKey(userId))
    }

    static func forget(_ userId: String) {
        allCases.forEach { UserDefaults.standard.removeObject(forKey: $0.storageKey(userId)) }
    }
}

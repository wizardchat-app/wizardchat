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

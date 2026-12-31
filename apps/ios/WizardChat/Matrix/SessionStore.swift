import Foundation
import UIKit
import Security
import os
import WizardChatCore

struct StoredSession: Codable {
    var session: Session
    var storeFolder: String
    var passphrase: String
    var excludeInsecureDevices: Bool?
    var displayName: String?
    var avatarUrl: String?

    var store: StoreConfig { store(process: SessionStore.appProcess) }

    var hasKeys: Bool {
        FileManager.default.fileExists(
            atPath: SessionStore.storePath(for: storeFolder).appendingPathComponent("matrix-sdk-crypto.sqlite3").path)
    }

    func store(process: String, pushRoom: String? = nil) -> StoreConfig {
        StoreConfig(location: SessionStore.storePath(for: storeFolder).path, passphrase: passphrase,
                    excludeInsecureDevices: excludeInsecureDevices, manualEncryptionSetup: true,
                    processName: process, cacheLocation: SessionStore.cachePath(for: storeFolder).path,
                    pushRoom: pushRoom)
    }

    /// A client next to the one the app has open; its stores are closed when `body` is done
    func withClient<T>(_ body: (WizardClient) async throws -> T) async throws -> T {
        let client = try await WizardClient.restore(session: session, store: store(process: SessionStore.pushProcess))
        do {
            let result = try await body(client)
            try? await client.pause(finishSending: true)
            return result
        } catch {
            try? await client.pause(finishSending: false)
            throw error
        }
    }

    static func newStore() -> (folder: String, config: StoreConfig) {
        var bytes = [UInt8](repeating: 0, count: 32)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        let folder = UUID().uuidString
        let path = SessionStore.storePath(for: folder)
        try? FileManager.default.createDirectory(at: path, withIntermediateDirectories: true)
        return (folder, StoreConfig(location: path.path, passphrase: Data(bytes).base64EncodedString(),
                                    manualEncryptionSetup: true, processName: SessionStore.appProcess,
                                    cacheLocation: SessionStore.cachePath(for: folder).path))
    }
}

private struct StoredAccounts: Codable {
    var active: String?
    var accounts: [StoredSession]
}

enum SessionStore {
    private static let service = "org.wizardchat.ios.session"
    private static let accountsKey = "accounts"
    private static let group = AppGroup.id
    private static let log = Logger(subsystem: "org.wizardchat.ios", category: "Session")
    static let appProcess = "main"
    static let extensionProcess = "nse"
    static let pushProcess = "push"

    static func all() -> [StoredSession] { read().accounts }

    static func active() -> StoredSession? {
        let state = read()
        return state.accounts.first { $0.session.userId == state.active } ?? state.accounts.first
    }

    static func save(_ stored: StoredSession) {
        var state = read()
        if let index = state.accounts.firstIndex(where: { $0.session.userId == stored.session.userId }) {
            state.accounts[index] = stored
        } else {
            state.accounts.append(stored)
        }
        if state.active == nil { state.active = stored.session.userId }
        write(state)
    }

    static func updateProfile(_ userId: String, displayName: String?, avatarUrl: String?) {
        var state = read()
        guard let index = state.accounts.firstIndex(where: { $0.session.userId == userId }),
              state.accounts[index].displayName != displayName || state.accounts[index].avatarUrl != avatarUrl
        else { return }
        state.accounts[index].displayName = displayName
        state.accounts[index].avatarUrl = avatarUrl
        write(state)
    }

    static func setActive(_ userId: String) {
        var state = read()
        guard state.accounts.contains(where: { $0.session.userId == userId }) else { return }
        state.active = userId
        write(state)
    }

    static func remove(_ userId: String) {
        var state = read()
        for stored in state.accounts where stored.session.userId == userId { removeStore(stored.storeFolder) }
        state.accounts.removeAll { $0.session.userId == userId }
        if state.active == userId { state.active = state.accounts.first?.session.userId }
        write(state)
    }

    private static func read() -> StoredAccounts {
        if let data = item(accountsKey), let state = try? JSONDecoder().decode(StoredAccounts.self, from: data) {
            return state
        }
        if let url = backupFile, let data = try? Data(contentsOf: url),
           let state = try? JSONDecoder().decode(StoredAccounts.self, from: data) {
            log.error("the keychain has no accounts, using the backup")
            write(state)
            return state
        }
        return StoredAccounts(active: nil, accounts: [])
    }

    private static func write(_ state: StoredAccounts) {
        guard let data = try? JSONEncoder().encode(state) else { return }
        var status = store(data, group: group)
        let shared = status == errSecSuccess
        if !shared {
            log.error("no keychain access to \(group, privacy: .public) (OSStatus \(status)), saving the accounts to the app's own keychain")
            status = store(data, group: nil)
        }
        if status != errSecSuccess { log.error("couldn't save the accounts: OSStatus \(status)") }
        backUp(shared ? nil : data)
    }

    // Sideloaded builds lose their keychain items when re-signed with another certificate
    private static var backupFile: URL? {
        guard Bundle.main.bundleURL.pathExtension == "app" else { return nil }
        return FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("accounts.json")
    }

    private static func backUp(_ data: Data?) {
        guard var url = backupFile else { return }
        guard let data else {
            try? FileManager.default.removeItem(at: url)
            return
        }
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        do {
            try data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try url.setResourceValues(values)
        } catch {
            log.error("couldn't back up the accounts: \(error)")
        }
    }

    private static func store(_ data: Data, group: String?) -> OSStatus {
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: accountsKey,
        ]
        if let group { query[kSecAttrAccessGroup as String] = group }
        let status = SecItemUpdate(query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        guard status == errSecItemNotFound else { return status }
        query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        query[kSecValueData as String] = data
        return SecItemAdd(query as CFDictionary, nil)
    }

    private static func item(_ account: String) -> Data? {
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecAttrAccessGroup as String: group,
            kSecReturnData as String: true,
        ]
        var result: AnyObject?
        if SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess { return result as? Data }
        query.removeValue(forKey: kSecAttrAccessGroup as String)
        query[kSecReturnAttributes as String] = true
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let found = result as? [String: Any], let data = found[kSecValueData as String] as? Data
        else { return nil }
        guard Bundle.main.bundleURL.pathExtension == "app" else { return data }
        let moved: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecAttrAccessGroup as String: group,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            kSecValueData as String: data,
        ]
        if SecItemAdd(moved as CFDictionary, nil) == errSecSuccess, let old = found[kSecAttrAccessGroup as String] {
            SecItemDelete([
                kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: service,
                kSecAttrAccount as String: account,
                kSecAttrAccessGroup as String: old,
            ] as CFDictionary)
        }
        return data
    }

    /// A copy of the account's own avatar, saved while it's active: the switcher can't always reach
    /// another account's server, and it's removed with the account's store
    private static func avatarFile(_ userId: String) -> URL? {
        guard let folder = all().first(where: { $0.session.userId == userId })?.storeFolder else { return nil }
        return storePath(for: folder).appendingPathComponent("account-avatar.png")
    }

    static func savedAvatar(_ userId: String) -> UIImage? {
        avatarFile(userId).flatMap { UIImage(contentsOfFile: $0.path) }
    }

    static func saveAvatar(_ image: UIImage?, for userId: String) {
        guard let file = avatarFile(userId) else { return }
        if let data = image?.pngData() {
            try? data.write(to: file, options: .atomic)
        } else {
            try? FileManager.default.removeItem(at: file)
        }
    }

    static func storePath(for folder: String) -> URL {
        _ = movedToGroup
        _ = cachesMovedOutOfGroup
        return accountsFolder.appendingPathComponent(folder, isDirectory: true)
    }

    static func cachePath(for folder: String) -> URL {
        cachesFolder.appendingPathComponent(folder, isDirectory: true)
    }

    private static var cachesFolder: URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("accounts", isDirectory: true)
    }

    private static var accountsFolder: URL {
        let base = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
            ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("accounts", isDirectory: true)
    }

    private static let movedToGroup: Void = {
        guard Bundle.main.bundleURL.pathExtension == "app" else { return }
        let old = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("accounts", isDirectory: true)
        let new = accountsFolder
        guard new != old, FileManager.default.fileExists(atPath: old.path),
              !FileManager.default.fileExists(atPath: new.path) else { return }
        try? FileManager.default.moveItem(at: old, to: new)
    }()

    private static let cachesMovedOutOfGroup: Void = {
        guard Bundle.main.bundleURL.pathExtension == "app" else { return }
        let files = FileManager.default
        let stores = (try? files.contentsOfDirectory(at: accountsFolder, includingPropertiesForKeys: nil)) ?? []
        for store in stores {
            for name in ["matrix-sdk-media.sqlite3", "matrix-sdk-event-cache.sqlite3"] {
                for suffix in ["", "-wal", "-shm"] {
                    try? files.removeItem(at: store.appendingPathComponent(name + suffix))
                }
            }
        }
        let folders = Set(stores.map(\.lastPathComponent))
        let caches = (try? files.contentsOfDirectory(at: cachesFolder, includingPropertiesForKeys: nil)) ?? []
        for cache in caches where !folders.contains(cache.lastPathComponent) {
            try? files.removeItem(at: cache)
        }
    }()

    static func removeStore(_ folder: String) {
        try? FileManager.default.removeItem(at: storePath(for: folder))
        try? FileManager.default.removeItem(at: cachePath(for: folder))
    }
}

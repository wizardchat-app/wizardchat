import Foundation
import WizardChatCore

@MainActor
final class MemberDirectory {
    static let shared = MemberDirectory()

    struct Profile {
        let name: String?
        let avatarUrl: String?
    }

    private var rooms: [String: Task<[String: Member], Never>] = [:]
    private var users: [String: Task<Profile, Never>] = [:]

    func profile(_ userId: String, in roomId: String?, client: WizardClient) async -> Profile {
        if let roomId {
            let task = rooms[roomId] ?? Task {
                guard let members = try? await client.members(roomId: roomId) else {
                    rooms[roomId] = nil
                    return [:]
                }
                return Dictionary(members.map { ($0.userId, $0) }, uniquingKeysWith: { a, _ in a })
            }
            rooms[roomId] = task
            if let member = await task.value[userId] {
                return Profile(name: member.displayName, avatarUrl: member.avatarUrl)
            }
        }
        let task = users[userId] ?? Task {
            guard let profile = try? await client.userProfile(userId: userId) else {
                users[userId] = nil
                return Profile(name: nil, avatarUrl: nil)
            }
            return Profile(name: profile.displayName, avatarUrl: profile.avatarUrl)
        }
        users[userId] = task
        return await task.value
    }

    func forget(roomId: String) {
        rooms[roomId] = nil
    }

    func reset() {
        rooms = [:]
        users = [:]
    }
}

extension MatrixSession {
    func memberProfile(_ userId: String, in roomId: String?) async -> MemberDirectory.Profile {
        guard let client else { return .init(name: nil, avatarUrl: nil) }
        return await MemberDirectory.shared.profile(userId, in: roomId, client: client)
    }
}

@MainActor
final class RoleStore: ObservableObject {
    nonisolated static let tagsEvent = "in.cinny.room.power_level_tags"

    @Published private(set) var rooms: [String: RoomRoles] = [:]
    private var client: WizardClient?
    private var requested: Set<String> = []
    private var subscription: Subscription?

    func start(_ client: WizardClient?) {
        subscription?.cancel()
        subscription = nil
        rooms = [:]
        requested = []
        self.client = client
        guard let client else { return }
        subscription = client.watchStateChanges { [weak self] change in
            guard change.eventType == Self.tagsEvent || change.eventType == "m.room.power_levels" else { return }
            Task { @MainActor in self?.changed(change.roomId) }
        }
    }

    func roles(in roomId: String?) -> RoomRoles? {
        guard let roomId else { return nil }
        if rooms[roomId] == nil, client != nil, requested.insert(roomId).inserted {
            Task { await refresh(roomId) }
        }
        return rooms[roomId]
    }

    func role(of userId: String, in roomId: String?) -> MemberRole? {
        roles(in: roomId)?.role(of: userId)
    }

    @discardableResult
    func refresh(_ roomId: String) async -> RoomRoles? {
        guard let client else { return nil }
        requested.insert(roomId)
        guard let roles = try? await client.roomRoles(roomId: roomId), self.client === client else { return rooms[roomId] }
        if rooms[roomId] != roles { rooms[roomId] = roles }
        return roles
    }

    private func changed(_ roomId: String) {
        guard requested.contains(roomId) else { return }
        Task { await refresh(roomId) }
    }
}

extension RoomRoles {
    func role(of userId: String) -> MemberRole {
        users.first { $0.userId == userId }?.role ?? defaultRole
    }
}

@MainActor
final class StatusDirectory {
    static let shared = StatusDirectory()
    private static let maxAge: TimeInterval = 5 * 60

    private var entries: [String: (status: CustomStatus?, at: Date)] = [:]
    private var pending: [String: Task<CustomStatus?, Never>] = [:]

    func status(of userId: String, client: WizardClient) async -> CustomStatus? {
        if let entry = entries[userId], Date.now.timeIntervalSince(entry.at) < Self.maxAge {
            return entry.status.flatMap(Self.live)
        }
        let task = pending[userId] ?? Task { (try? await client.customStatus(userId: userId)) ?? nil }
        pending[userId] = task
        let status = await task.value
        pending[userId] = nil
        entries[userId] = (status, .now)
        return Self.live(status)
    }

    private static func live(_ status: CustomStatus?) -> CustomStatus? {
        guard let status else { return nil }
        if let expiresAt = status.expiresAt, Double(expiresAt) / 1000 <= Date.now.timeIntervalSince1970 { return nil }
        return status
    }
}

/// Others' presence for the avatars on screen, refreshed every minute while shown
@MainActor
final class PresenceStore: ObservableObject {
    private static let refreshInterval: TimeInterval = 60

    @Published private(set) var states: [String: Presence] = [:]
    /// `nil` until the server has been asked
    @Published private(set) var supported: Bool?

    private var client: WizardClient?
    private var fetchedAt: [String: Date] = [:]
    private var pending: Set<String> = []

    var visible: Bool { supported == true }

    /// Shows the last known answer right away; the check itself sets you online, so send your status after it
    func start(_ client: WizardClient?, userId: String?) async {
        self.client = client
        states = [:]
        fetchedAt = [:]
        let key = userId.map { "presenceSupported.\($0)" }
        supported = key.flatMap { UserDefaults.standard.object(forKey: $0) as? Bool }
        guard let client else { return }
        let supported = (try? await client.presenceSupported()) ?? false
        guard self.client === client else { return }
        self.supported = supported
        if let key { UserDefaults.standard.set(supported, forKey: key) }
    }

    func track(_ userId: String) async {
        while !Task.isCancelled {
            await refresh(userId)
            try? await Task.sleep(for: .seconds(Self.refreshInterval))
        }
    }

    private func refresh(_ userId: String) async {
        guard visible, let client, !pending.contains(userId) else { return }
        if let at = fetchedAt[userId], Date.now.timeIntervalSince(at) < Self.refreshInterval - 1 { return }
        pending.insert(userId)
        let info = try? await client.presence(userId: userId)
        pending.remove(userId)
        guard self.client === client else { return }
        fetchedAt[userId] = .now
        if let state = info?.state, states[userId] != state { states[userId] = state }
    }
}

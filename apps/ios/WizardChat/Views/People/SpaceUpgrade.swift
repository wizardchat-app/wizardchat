import SwiftUI
import WizardChatCore

/// Outlives the settings sheet, which closes once the new room or space takes the old one's place
@MainActor
final class RoomUpgrades: ObservableObject {
    struct Incomplete {
        let title: String
        let message: String
    }

    static let shared = RoomUpgrades()
    @Published private(set) var running: Set<String> = []
    @Published var incomplete: Incomplete?

    func start(_ roomId: String, client: WizardClient, onRoomDone: ((String) -> Void)? = nil) {
        guard running.insert(roomId).inserted else { return }
        let isSpace = onRoomDone == nil
        let work = BackgroundWork("room-upgrade")
        Task {
            defer {
                running.remove(roomId)
                work.end()
            }
            do {
                let result = try await client.upgradeRoom(roomId: roomId)
                var missing: [String] = []
                if !result.unchanged.isEmpty {
                    missing.append(L10n.format(isSpace ? "space.upgrade.unchanged" : "room.upgrade.unchanged",
                                               result.unchanged.formatted(.list(type: .and))))
                }
                if result.notInvited > 0 { missing.append(L10n.format("space.upgrade.notInvited", "\(result.notInvited)")) }
                if result.settingsMissing { missing.append(String(localized: "space.upgrade.settingsMissing")) }
                onRoomDone?(result.roomId)
                if !missing.isEmpty {
                    // An alert can't open while the settings sheet closes
                    if !isSpace { try? await Task.sleep(for: .milliseconds(700)) }
                    incomplete = Incomplete(title: String(localized: isSpace ? "space.upgrade.incomplete" : "room.upgrade.incomplete"),
                                            message: missing.joined(separator: "\n\n"))
                } else if isSpace {
                    CopyToast.shared.show(String(localized: "space.upgrade.done"))
                }
            } catch {
                CopyToast.shared.show(L10n.format("common.error", error.localizedDescription))
            }
        }
    }
}

struct SpaceUpgradeSection: View {
    let spaceId: String
    let version: RoomVersionInfo

    @EnvironmentObject private var session: MatrixSession
    @ObservedObject private var upgrades = RoomUpgrades.shared
    @Environment(\.theme) private var theme
    @State private var confirm = false

    private var upgrading: Bool { upgrades.running.contains(spaceId) }

    var body: some View {
        Section {
            if let upgradeTo = version.upgradeTo {
                Button { confirm = true } label: {
                    LabeledContent {
                        if upgrading { ProgressView().tint(theme.textMuted) } else { Text(version.current) }
                    } label: {
                        Label(String(localized: "space.upgrade.title"), image: "ph-arrow-up-regular")
                    }
                }
                .disabled(upgrading)
                .alert(String(localized: "space.upgrade.title"), isPresented: $confirm) {
                    Button(String(localized: "space.upgrade.title"), role: .destructive) {
                        if let client = session.client { upgrades.start(spaceId, client: client) }
                    }
                    Button(String(localized: "common.cancel"), role: .cancel) {}
                } message: {
                    Text(L10n.format("space.upgrade.confirm", upgradeTo))
                }
            } else {
                Text(L10n.format("room.upgrade.currentVersion", version.current)).foregroundStyle(theme.textMuted)
            }
        }
    }
}

struct SpaceUpgradeNotice: View {
    let spaceId: String

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var busy = false

    var body: some View {
        HStack(spacing: WZ.Space.space4) {
            Image("ph-arrow-up-regular")
                .font(.system(size: WZ.SizeIcon.md))
                .foregroundStyle(theme.textMuted)
            Text(String(localized: "space.upgrade.upgraded"))
                .font(.wizard(WZ.FontSize.sm))
                .foregroundStyle(theme.textPrimary)
            Spacer(minLength: WZ.Space.space0)
            Button {
                Task { await join() }
            } label: {
                if busy {
                    ProgressView().controlSize(.small)
                } else {
                    Text(String(localized: "common.join"))
                }
            }
            .buttonStyle(.borderless)
            .font(.wizard(WZ.FontSize.sm, .semibold))
            .foregroundStyle(theme.control)
            .disabled(busy)
        }
    }

    private func join() async {
        busy = true
        defer { busy = false }
        do {
            _ = try await session.client?.joinUpgradedRoom(roomId: spaceId)
        } catch {
            CopyToast.shared.show(L10n.format("common.error", error.localizedDescription))
        }
    }
}

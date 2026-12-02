import SwiftUI
import WizardChatCore

struct RoomBridge: Identifiable {
    struct Part {
        let id: String
        let name: String?
        let avatarUrl: String?
        let externalUrl: URL?
        var label: String { name ?? id }
    }

    let id: String
    let bot: String
    let creator: String?
    let protocolPart: Part
    let network: Part?
    let channel: Part

    static func load(client: WizardClient, roomId: String) async -> [RoomBridge] {
        var byKey: [String: RoomBridge] = [:]
        var order: [String] = []
        for type in ["m.bridge", "uk.half-shot.bridge"] {
            for pair in (try? await client.stateEventsOfType(roomId: roomId, eventType: type)) ?? [] {
                guard pair.count == 2, case .string(let key) = pair[0], byKey[key] == nil,
                      let bridge = parse(key: key, content: pair[1]) else { continue }
                byKey[key] = bridge
                order.append(key)
            }
        }
        return order.compactMap { byKey[$0] }
    }

    private static func parse(key: String, content: JSONValue) -> RoomBridge? {
        guard case .object(let fields) = content, case .string(let bot)? = fields["bridgebot"], !bot.isEmpty,
              let protocolPart = part(fields["protocol"]), let channel = part(fields["channel"]) else { return nil }
        var creator: String?
        if case .string(let value)? = fields["creator"] { creator = value }
        return RoomBridge(id: key, bot: bot, creator: creator, protocolPart: protocolPart,
                          network: part(fields["network"]), channel: channel)
    }

    private static func part(_ value: JSONValue?) -> Part? {
        guard case .object(let fields)? = value else { return nil }
        let id: String
        switch fields["id"] {
        case .string(let text)? where !text.isEmpty: id = text
        case .number(let number)?: id = String(Int(number))
        default: return nil
        }
        func text(_ key: String) -> String? {
            if case .string(let value)? = fields[key], !value.isEmpty { return value }
            return nil
        }
        let avatar = text("avatar_url").flatMap { $0.hasPrefix("mxc://") ? $0 : nil }
        let external = text("external_url").flatMap { $0.hasPrefix("http") ? URL(string: $0) : nil }
        return Part(id: id, name: text("displayname"), avatarUrl: avatar, externalUrl: external)
    }
}

struct RoomBridgesView: View {
    let roomId: String
    let bridges: [RoomBridge]
    @Environment(\.theme) private var theme
    @Environment(\.openURL) private var openURL
    @State private var profileUserId: String?

    var body: some View {
        ThemedList {
            ForEach(bridges) { bridge in
                Section {
                    HStack(spacing: WZ.Space.space5) {
                        AvatarView(name: bridge.protocolPart.label, url: bridge.protocolPart.avatarUrl, size: WZ.SizeAvatar.md, initial: true)
                        VStack(alignment: .leading, spacing: WZ.Space.space1) {
                            Text(bridge.protocolPart.label).font(.wizard(WZ.FontSize.md, .semibold))
                            if let network = bridge.network {
                                Text(network.label).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.textMuted)
                            }
                            if let url = bridge.channel.externalUrl {
                                Button(bridge.channel.label) { openURL(url) }
                                    .font(.wizard(WZ.FontSize.sm))
                                    .buttonStyle(.plain)
                                    .foregroundStyle(theme.control)
                            } else {
                                Text(bridge.channel.label).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.textMuted)
                            }
                        }
                    }
                    Button { profileUserId = bridge.bot } label: {
                        LabeledContent(String(localized: "room.settings.bridges.bot"), value: bridge.bot)
                    }
                    if let creator = bridge.creator {
                        Button { profileUserId = creator } label: {
                            LabeledContent(String(localized: "room.settings.bridges.createdBy"), value: creator)
                        }
                    }
                }
            }
        }
        .foregroundStyle(theme.textPrimary)
        .navigationTitle(String(localized: "room.settings.bridges.title"))
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: Binding(get: { profileUserId.map(IdentifiedString.init) }, set: { profileUserId = $0?.id })) { item in
            UserProfileSheet(userId: item.id, roomId: roomId)
        }
    }
}

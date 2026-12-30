import SwiftUI
import WizardChatCore

struct ForwardTarget: Identifiable {
    let id: String
    let preview: String
}

/// Picks rooms or DMs to forward a message to, with an optional message
struct ForwardSheet: View {
    let fromRoomId: String
    let eventId: String
    let preview: String

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme
    @State private var search = ""
    @State private var selected: [String] = []
    @State private var message = ""
    @State private var sending = false

    private var rooms: [RoomSummary] {
        let query = search.trimmingCharacters(in: .whitespaces)
        let eligible = (session.roomList?.allJoinedRooms ?? [])
            .filter { !$0.isInvite && !$0.isSpace && $0.canSendMessages && ($0.isDirect || !$0.isVoice) }
            .filter { query.isEmpty || $0.displayName.localizedCaseInsensitiveContains(query) }
        guard query.isEmpty else {
            return eligible.sorted { $0.displayName.localizedCaseInsensitiveCompare($1.displayName) == .orderedAscending }
        }
        return eligible.sorted { a, b in
            if (a.unreadMentions > 0) != (b.unreadMentions > 0) { return a.unreadMentions > 0 }
            if a.unreadMessages != b.unreadMessages { return a.unreadMessages > b.unreadMessages }
            return (a.latestEventTs ?? a.lastActivity ?? 0) > (b.latestEventTs ?? b.lastActivity ?? 0)
        }
    }

    var body: some View {
        NavigationStack {
            ThemedList {
                ForEach(rooms) { room in
                    Button { toggle(room.id) } label: {
                        HStack(spacing: WZ.Space.space5) {
                            AvatarView(name: room.displayName, url: room.avatarUrl, id: room.avatarId, size: WZ.SizeAvatar.sm, initial: !room.showsPerson)
                            Text(room.displayName).foregroundStyle(theme.textPrimary).lineLimit(1)
                            Spacer()
                            Image(selected.contains(room.id) ? "ph-check-circle-fill" : "ph-circle-regular")
                                .font(.system(size: WZ.SizeIcon.md))
                                .foregroundStyle(selected.contains(room.id) ? theme.accent : theme.textMuted)
                        }
                    }
                    .disabled(sending)
                }
            }
            .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always),
                        prompt: Text(String(localized: "timeline.forwardSearchPlaceholder")))
            .safeAreaInset(edge: .bottom, spacing: WZ.Space.space0) { composer }
            .navigationTitle(String(localized: "timeline.forwardPickerTitle"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(String(localized: "common.cancel")) { dismiss() } }
            }
            .tint(theme.control)
        }
    }

    private var composer: some View {
        VStack(alignment: .leading, spacing: WZ.Space.space4) {
            if !preview.isEmpty {
                HStack(spacing: WZ.Space.space4) {
                    Capsule().fill(theme.accent).frame(width: WZ.Space.space1)
                    VStack(alignment: .leading, spacing: WZ.Space.space0) {
                        Label {
                            Text(String(localized: "timeline.forwarded")).italic()
                        } icon: {
                            Image("ph-arrow-bend-up-right-regular")
                        }
                        .font(.wizard(WZ.FontSize.sm))
                        .foregroundStyle(theme.textMuted)
                        Text(preview)
                            .font(.wizard(WZ.FontSize.sm))
                            .foregroundStyle(theme.textPrimary)
                            .lineLimit(1)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
            }
            HStack(spacing: WZ.Space.space4) {
                TextField(String(localized: "timeline.forwardMessagePlaceholder"), text: $message, axis: .vertical)
                    .lineLimit(1...4)
                    .padding(.horizontal, WZ.Space.space5)
                    .padding(.vertical, WZ.Space.space4)
                    .background(theme.fill, in: RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous))
                Button {
                    Task { await send() }
                } label: {
                    if sending {
                        ProgressView()
                    } else {
                        Text(String(localized: "common.send")).font(.wizard(WZ.FontSize.md, .semibold))
                    }
                }
                .buttonStyle(.borderedProminent)
                .tint(theme.accent)
                .opacity(selected.isEmpty ? 0.4 : 1)
                .allowsHitTesting(!selected.isEmpty && !sending)
            }
        }
        .padding(WZ.Space.space6)
        .background(.bar)
    }

    private func toggle(_ roomId: String) {
        if let index = selected.firstIndex(of: roomId) {
            selected.remove(at: index)
        } else {
            selected.append(roomId)
        }
    }

    private func send() async {
        guard !sending, !selected.isEmpty, let client = session.client else { return }
        sending = true
        defer { sending = false }
        let text = message.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            for roomId in selected {
                try await client.forwardEvent(fromRoomId: fromRoomId, eventId: eventId, toRoomId: roomId, message: text.isEmpty ? nil : text)
            }
            dismiss()
        } catch {
            CopyToast.shared.show(L10n.format("common.error", error.localizedDescription))
        }
    }
}

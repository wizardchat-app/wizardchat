import SwiftUI
import WizardChatCore

struct RailProfileSheet: View {
    let onSettings: () -> Void

    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var prefs: AppPreferences
    @EnvironmentObject private var presence: PresenceStore
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    @State private var editingStatus = false
    @State private var editingAccounts = false
    @State private var addingAccount = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    header
                    Button { editingStatus = true } label: {
                        row(icon: "ph-smiley-regular", title: session.customStatus?.text ?? String(localized: "status.addStatus"),
                            muted: session.customStatus == nil)
                    }
                    NavigationLink { ProfileSettings() } label: {
                        row(icon: "ph-pencil-simple-regular", title: String(localized: "profile.editProfile"))
                    }
                }
                .listRowBackground(theme.groupedRow)

                Section {
                    ForEach(PresenceOverride.allCases, id: \.self) { option in
                        Button { prefs.presenceOverride = option } label: {
                            HStack(spacing: WZ.Space.space5) {
                                PresenceDot(state: option, size: 12)
                                    .frame(width: WZ.SizeIcon.md)
                                Text(option.label)
                                    .font(.wizard(WZ.FontSize.lg))
                                    .foregroundStyle(theme.textPrimary)
                                Spacer()
                                if prefs.presenceOverride == option {
                                    Image("ph-check-bold").foregroundStyle(theme.accent)
                                }
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                } header: {
                    Text(String(localized: "presence.changeStatus"))
                } footer: {
                    if presence.supported == false { Text(String(localized: "presence.unsupported")) }
                }
                .listRowBackground(theme.groupedRow)

                AccountsEditor(editing: editingAccounts, adding: $addingAccount, onSwitch: { userId in
                    dismiss()
                    Task { await session.switchAccount(to: userId) }
                }) {
                    HStack {
                        Text(String(localized: editingAccounts ? "settings.accounts.manageTitle" : "settings.accounts.switch"))
                        Spacer()
                        AccountsEditToggle(editing: $editingAccounts)
                            .font(.system(size: WZ.SizeIcon.md))
                            .foregroundStyle(theme.control)
                    }
                }

                Section {
                    Button(action: onSettings) {
                        row(icon: "ph-gear-regular", title: String(localized: "settings.title"))
                    }
                }
                .listRowBackground(theme.groupedRow)
            }
            .listStyle(.insetGrouped)
            .scrollContentBackground(.hidden)
            .background(theme.groupedBackground.ignoresSafeArea())
            .navigationTitle(String(localized: "settings.account.title"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button(String(localized: "common.done")) { dismiss() }.fontWeight(.semibold)
                }
            }
            .tint(theme.control)
        }
        .presentationDetents([.large])
        .sheet(isPresented: $editingStatus) { CustomStatusSheet() }
        .addAccountSheet(isPresented: $addingAccount)
        .task { await session.refreshAccountProfiles() }
    }

    private var header: some View {
        HStack(spacing: WZ.Space.space5) {
            let name = session.displayName ?? session.userId ?? ""
            AvatarView(name: name, url: session.avatarUrl, id: session.userId, size: WZ.SizeAvatar.lg, presenceOf: session.userId)
            VStack(alignment: .leading, spacing: WZ.Space.space1) {
                Text(name)
                    .font(.wizard(WZ.FontSize.xl, .semibold))
                    .foregroundStyle(theme.textPrimary)
                Text(session.userId ?? "")
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textSecondary)
            }
            .lineLimit(1)
        }
        .padding(.vertical, WZ.Space.space2)
    }

    private func row(icon: String, title: String, muted: Bool = false) -> some View {
        HStack(spacing: WZ.Space.space5) {
            Image(icon)
                .font(.system(size: WZ.SizeIcon.md))
                .foregroundStyle(theme.textMuted)
                .frame(width: WZ.SizeIcon.md)
            Text(title)
                .font(.wizard(WZ.FontSize.lg))
                .foregroundStyle(muted ? theme.textMuted : theme.textPrimary)
                .lineLimit(1)
            Spacer(minLength: 0)
        }
        .contentShape(Rectangle())
    }
}

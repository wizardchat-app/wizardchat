import SwiftUI
import UIKit
import WizardChatCore

struct AccountSwitchSheet: View {
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    @State private var editing = false
    @State private var adding = false

    var body: some View {
        NavigationStack {
            List {
                AccountsEditor(editing: editing, adding: $adding) { userId in
                    dismiss()
                    Task { await session.switchAccount(to: userId) }
                }
            }
            .listStyle(.insetGrouped)
            .scrollContentBackground(.hidden)
            .background(theme.groupedBackground.ignoresSafeArea())
            .navigationTitle(String(localized: editing ? "settings.accounts.manageTitle" : "settings.accounts.switch"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button { dismiss() } label: { Image("ph-x-regular") }
                        .accessibilityLabel(String(localized: "common.close"))
                }
                ToolbarItem(placement: .topBarTrailing) { AccountsEditToggle(editing: $editing) }
            }
            .tint(theme.control)
            .addAccountSheet(isPresented: $adding)
        }
        .presentationDetents([.medium, .large])
        .task { await session.refreshAccountProfiles() }
    }
}

struct AccountsPage: View {
    @EnvironmentObject private var session: MatrixSession
    @State private var editing = false
    @State private var adding = false

    var body: some View {
        SettingsPage(title: editing ? "settings.accounts.manageTitle" : "settings.accounts.switch") {
            AccountsEditor(editing: editing, adding: $adding) { userId in
                Task { await session.switchAccount(to: userId) }
            }
        }
        .addAccountSheet(isPresented: $adding)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) { AccountsEditToggle(editing: $editing) }
        }
        .task { await session.refreshAccountProfiles() }
    }
}

struct AccountsEditToggle: View {
    @Binding var editing: Bool

    var body: some View {
        Button { withAnimation { editing.toggle() } } label: {
            Image(editing ? "ph-check-bold" : "ph-pencil-simple-regular")
        }
        .accessibilityLabel(String(localized: editing ? "common.done" : "settings.accounts.manageTitle"))
    }
}

struct AccountsEditor<Header: View>: View {
    let editing: Bool
    @Binding var adding: Bool
    let onSwitch: (String) -> Void
    @ViewBuilder var header: () -> Header

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var loggingOut: MatrixSession.Account?

    var body: some View {
        Section {
            ForEach(session.accountsActiveFirst) { account in
                let current = account.userId == session.userId
                Button {
                    guard !editing, !current else { return }
                    onSwitch(account.userId)
                } label: {
                    AccountRow(account: account, current: current) {
                        if editing {
                            Button { loggingOut = account } label: {
                                Image("ph-sign-out-regular")
                                    .font(.system(size: WZ.SizeIcon.lg))
                                    .foregroundStyle(theme.danger)
                                    .frame(width: WZ.SizeIcon.lg, height: WZ.SizeIcon.lg)
                                    .contentShape(Rectangle())
                            }
                            .buttonStyle(.borderless)
                            .accessibilityLabel(L10n.format("settings.accounts.logoutOf", account.displayName ?? account.userId))
                        } else {
                            ActiveMark(active: current)
                        }
                    }
                }
                .buttonStyle(.plain)
            }
            if editing {
                Button { adding = true } label: {
                    HStack(spacing: WZ.Space.space5) {
                        Image("ph-plus-regular")
                            .font(.system(size: WZ.SizeIcon.md))
                            .frame(width: WZ.SizeAvatar.sm)
                        Text(String(localized: "settings.accounts.add"))
                        Spacer(minLength: 0)
                    }
                    .contentShape(Rectangle())
                }
                .foregroundStyle(theme.control)
            }
        } header: {
            header()
        }
        .listRowBackground(theme.groupedRow)
        .confirmationDialog(L10n.format("settings.accounts.logoutOf", loggingOut?.displayName ?? loggingOut?.userId ?? ""),
                            isPresented: Binding(get: { loggingOut != nil }, set: { if !$0 { loggingOut = nil } }),
                            titleVisibility: .visible, presenting: loggingOut) { account in
            Button(String(localized: "settings.account.logout"), role: .destructive) {
                Task { await session.logout(account.userId) }
            }
        }
    }
}

extension AccountsEditor where Header == EmptyView {
    init(editing: Bool, adding: Binding<Bool>, onSwitch: @escaping (String) -> Void) {
        self.init(editing: editing, adding: adding, onSwitch: onSwitch) { EmptyView() }
    }
}

private struct AddAccountSheetModifier: ViewModifier {
    @Binding var isPresented: Bool
    @EnvironmentObject private var session: MatrixSession

    func body(content: Content) -> some View {
        content.sheet(isPresented: $isPresented, onDismiss: { Task { await session.cancelBrowserLogin() } }) {
            AddAccountSheet()
        }
    }
}

extension View {
    func addAccountSheet(isPresented: Binding<Bool>) -> some View {
        modifier(AddAccountSheetModifier(isPresented: isPresented))
    }
}

struct ActiveMark: View {
    let active: Bool
    @Environment(\.theme) private var theme

    var body: some View {
        Image(active ? "ph-check-circle-fill" : "ph-circle-regular")
            .font(.system(size: WZ.SizeIcon.lg))
            .foregroundStyle(active ? theme.accent : theme.textMuted)
    }
}

struct AccountRow<Trailing: View>: View {
    let account: MatrixSession.Account
    let current: Bool
    @ViewBuilder var trailing: () -> Trailing

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var saved: UIImage?

    var body: some View {
        HStack(spacing: WZ.Space.space5) {
            Group {
                if current || saved == nil {
                    AvatarView(name: account.displayName ?? account.userId, url: current ? session.avatarUrl : nil,
                               id: account.userId, size: WZ.SizeAvatar.sm)
                } else if let saved {
                    Image(uiImage: saved).resizable().scaledToFill()
                        .frame(width: WZ.SizeAvatar.sm, height: WZ.SizeAvatar.sm)
                        .clipShape(Circle())
                }
            }
            VStack(alignment: .leading, spacing: 0) {
                Text(account.displayName ?? account.userId)
                    .font(.wizard(WZ.FontSize.lg))
                    .foregroundStyle(theme.textPrimary)
                Text(account.userId)
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textSecondary)
            }
            .lineLimit(1)
            Spacer(minLength: 0)
            trailing()
        }
        .contentShape(Rectangle())
        .task(id: account.userId) { saved = SessionStore.savedAvatar(account.userId) }
    }
}

extension MatrixSession {
    var accountsActiveFirst: [Account] {
        accounts.filter { $0.userId == userId } + accounts.filter { $0.userId != userId }
    }
}

/// SwiftUI tabs take no gestures, so the long press goes on the UIKit tab bar behind the TabView
struct LastTabLongPress: UIViewRepresentable {
    let action: () -> Void

    func makeUIView(context: Context) -> Probe { Probe() }

    func updateUIView(_ view: Probe, context: Context) {
        view.action = action
        view.attach()
    }

    final class Probe: UIView, UIGestureRecognizerDelegate {
        var action: () -> Void = {}
        private weak var tabBar: UITabBar?
        private lazy var recognizer: UILongPressGestureRecognizer = {
            let recognizer = UILongPressGestureRecognizer(target: self, action: #selector(pressed(_:)))
            recognizer.minimumPressDuration = 0.4
            recognizer.delegate = self
            return recognizer
        }()

        override func didMoveToWindow() {
            super.didMoveToWindow()
            attach()
        }

        func attach() {
            guard tabBar == nil, let root = window?.rootViewController, let bar = Self.tabBar(in: root) else { return }
            bar.addGestureRecognizer(recognizer)
            tabBar = bar
        }

        func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
            guard let bar = tabBar else { return false }
            return isOnLastItem(touch.location(in: bar), in: bar)
        }

        func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
            true
        }

        @objc private func pressed(_ recognizer: UILongPressGestureRecognizer) {
            guard recognizer.state == .began else { return }
            for other in tabBar?.gestureRecognizers ?? [] where other !== recognizer && other.isEnabled {
                other.isEnabled = false
                other.isEnabled = true
            }
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            action()
        }

        private func isOnLastItem(_ point: CGPoint, in bar: UITabBar) -> Bool {
            var view = bar.hitTest(point, with: nil)
            while let current = view, !(current is UIControl) { view = current.superview }
            guard let button = view, let row = button.superview else { return false }
            var buttons = row.subviews.filter { $0 is UIControl }.sorted { $0.frame.minX < $1.frame.minX }
            if bar.effectiveUserInterfaceLayoutDirection == .rightToLeft { buttons.reverse() }
            return buttons.count == bar.items?.count && buttons.last === button
        }

        private static func tabBar(in controller: UIViewController) -> UITabBar? {
            if let tabs = controller as? UITabBarController { return tabs.tabBar }
            for child in controller.children {
                if let bar = tabBar(in: child) { return bar }
            }
            return nil
        }
    }
}

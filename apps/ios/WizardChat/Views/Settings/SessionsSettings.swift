import WizardChatCore
import SwiftUI

extension DeviceInfo: @retroactive Identifiable {
    public var id: String { deviceId }
    var name: String? { displayName }
    var lastSeen: Date? { lastSeenTs.map { Date(timeIntervalSince1970: TimeInterval($0) / 1000) } }
}

struct SessionsSettings: View {
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @Environment(\.openURL) private var openURL

    @State private var devices: [DeviceInfo] = []
    @State private var loading = true
    @State private var error: String?
    @State private var showRecoveryKeyEntry = false
    @State private var verification: VerificationModel?
    @State private var canLinkDevices = false
    @State private var linkingDevice = false
    @State private var newRecoveryKey: String?
    private var isVerified: Bool { session.encryption?.deviceVerified == true }
    private var recoveryDisabled: Bool { session.encryption?.recovery == "disabled" }

    var body: some View {
        SettingsPage(title: "settings.sessions.title") {
            SettingsSection(title: "settings.sessions.currentDevice",
                            note: isVerified ? nil : "settings.encryption.enterRecoveryKeyNote") {
                if let current = devices.first(where: { $0.id == session.deviceId }) {
                    NavigationLink {
                        DeviceDetailView(device: current, isCurrent: true, verified: isVerified, onRename: rename)
                    } label: {
                        DeviceSummary(device: current, verified: isVerified)
                    }
                } else if loading {
                    ProgressView().tint(theme.accent).frame(maxWidth: .infinity)
                }
                if !isVerified {
                    ActionRow(label: String(localized: "settings.encryption.verifyWithDevice")) {
                        verification = VerificationModel(.ownDevice)
                    }
                }
                if recoveryDisabled {
                    if isVerified {
                        ActionRow(label: String(localized: "settings.encryption.setUpRecoveryKey")) {
                            Task { await setUpRecovery(reset: false) }
                        }
                    }
                } else {
                    ActionRow(label: String(localized: "settings.keyBackup.enterRecoveryKeyTitle")) {
                        showRecoveryKeyEntry = true
                    }
                }
            }
            if canLinkDevices && isVerified {
                SettingsSection {
                    ActionRow(label: String(localized: "auth.qr.linkTitle")) { linkingDevice = true }
                }
            }
            let others = devices.filter { $0.id != session.deviceId }
            SettingsSection(title: "settings.sessions.yourDevices", note: "settings.sessions.devicesDescription") {
                if others.isEmpty && !loading {
                    Text(String(localized: "settings.sessions.noSessionsFound")).foregroundStyle(theme.textMuted)
                }
                ForEach(others) { device in
                    NavigationLink {
                        DeviceDetailView(device: device, isCurrent: false, verified: device.isVerified, onRename: rename,
                                         onVerify: { verification = VerificationModel(.device($0.id)) },
                                         onRemoved: { await reload() })
                    } label: {
                        DeviceSummary(device: device, verified: device.isVerified)
                    }
                }
            }
            if let error { StatusText(text: error) }
        }
        .task {
            await reload()
            canLinkDevices = await session.canLinkDevices()
        }
        .sheet(isPresented: $linkingDevice, onDismiss: { Task { await reload() } }) { LinkDeviceSheet() }
        .sheet(isPresented: $showRecoveryKeyEntry, onDismiss: refreshState) { RecoveryKeyEntrySheet() }
        .sheet(item: $verification, onDismiss: { refreshState(); Task { await reload() } }) { model in
            VerificationSheet(model: model)
        }
        .alert(String(localized: "settings.encryption.setUpRecoveryKey"), isPresented: Binding(get: { newRecoveryKey != nil },
                                                          set: { if !$0 { newRecoveryKey = nil } })) {
            Button(String(localized: "common.copy")) { UIPasteboard.general.string = newRecoveryKey }
            Button(String(localized: "common.done"), role: .cancel) {}
        } message: {
            Text(L10n.format("settings.encryption.recoveryKeySaveHint", newRecoveryKey ?? ""))
        }
    }

    private func refreshState() {}

    private func reload() async {
        refreshState()
        loading = true
        defer { loading = false }
        do {
            devices = try await session.requireClient.devices()
                .sorted { ($0.lastSeen ?? .distantPast) > ($1.lastSeen ?? .distantPast) }
            error = nil
        } catch {
            self.error = L10n.format("settings.sessions.loadSessionsFailed", "\(error.localizedDescription)")
        }
    }

    private func rename(_ device: DeviceInfo, _ name: String) async {
        do {
            try await session.requireClient.renameDevice(deviceId: device.id, name: name)
            await reload()
        } catch {
            self.error = L10n.format("settings.sessions.renameSessionFailed", "\(error.localizedDescription)")
        }
    }

    private func setUpRecovery(reset: Bool) async {
        do {
            newRecoveryKey = reset ? try await session.resetRecoveryKey() : try await session.enableRecovery()
            refreshState()
        } catch {
            self.error = L10n.format("settings.keyBackup.setupFailed", "\(error.localizedDescription)")
        }
    }
}

private func deviceIcon(_ device: DeviceInfo) -> String {
    let name = (device.name ?? "").lowercased()
    if name.contains("ios") || name.contains("iphone") || name.contains("android") { return "ph-device-mobile-regular" }
    if name.contains("web") || name.contains("browser") { return "ph-globe-simple-regular" }
    return "ph-desktop-regular"
}

private struct DeviceSummary: View {
    let device: DeviceInfo
    let verified: Bool?
    @Environment(\.theme) private var theme

    var body: some View {
        HStack(spacing: WZ.Space.space5) {
            Image(deviceIcon(device))
                .font(.system(size: WZ.SizeIcon.lg))
                .foregroundStyle(theme.textMuted)
                .frame(width: WZ.Space.space9)
            VStack(alignment: .leading, spacing: WZ.Space.space1) {
                Text(device.name ?? device.id)
                    .foregroundStyle(theme.textPrimary)
                    .lineLimit(1)
                subtitle
                    .font(.wizard(WZ.FontSize.sm))
                    .lineLimit(1)
            }
        }
    }

    private var subtitle: Text {
        var text = Text("")
        if let verified {
            text = Text(String(localized: verified ? "common.verified" : "settings.sessions.unverified"))
                .foregroundColor(verified ? theme.success : theme.danger)
        }
        if let lastSeen = device.lastSeen {
            let time = lastSeen.formatted(.relative(presentation: .named))
            text = text + Text((verified == nil ? "" : " · ") + time).foregroundColor(theme.textMuted)
        }
        return text
    }
}

private struct DeviceDetailView: View {
    let device: DeviceInfo
    let isCurrent: Bool
    let verified: Bool?
    let onRename: (DeviceInfo, String) async -> Void
    var onVerify: ((DeviceInfo) -> Void)?
    var onRemoved: (() async -> Void)?

    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    @State private var name: String?
    @State private var renaming = false
    @State private var newName = ""
    @State private var removing = false

    var body: some View {
        SettingsPage(title: "\(name ?? device.name ?? device.id)") {
            SettingsSection(note: "settings.sessions.renameSessionHint") {
                Button { newName = name ?? device.name ?? ""; renaming = true } label: {
                    LabeledContent(String(localized: "common.name")) {
                        Text(name ?? device.name ?? device.id).foregroundStyle(theme.textMuted).lineLimit(1)
                    }
                }
                .foregroundStyle(theme.textPrimary)
            }
            SettingsSection {
                LabeledContent(String(localized: "settings.sessions.sessionId")) {
                    Text(device.id).foregroundStyle(theme.textMuted).textSelection(.enabled)
                }
                if let ip = device.lastSeenIp {
                    LabeledContent(String(localized: "settings.sessions.lastSeenIp")) {
                        Text(ip).foregroundStyle(theme.textMuted).textSelection(.enabled)
                    }
                }
                if let lastSeen = device.lastSeen {
                    LabeledContent(String(localized: "settings.sessions.lastSeen")) {
                        Text(lastSeen.formatted(.relative(presentation: .named))).foregroundStyle(theme.textMuted)
                    }
                }
                if let verified {
                    LabeledContent(String(localized: "settings.encryption.title")) {
                        Text(String(localized: verified ? "common.verified" : "settings.sessions.unverified"))
                            .foregroundStyle(verified ? theme.success : theme.danger)
                    }
                }
            }
            if !isCurrent, verified == false, let onVerify {
                SettingsSection {
                    ActionRow(label: String(localized: "settings.sessions.verify")) { onVerify(device) }
                }
            }
            if !isCurrent, onRemoved != nil {
                SettingsSection {
                    ActionRow(label: String(localized: "settings.sessions.removeSession"), role: .destructive) { removing = true }
                }
            }
        }
        .alert(String(localized: "common.rename"), isPresented: $renaming) {
            TextField("", text: $newName)
            Button(String(localized: "common.cancel"), role: .cancel) {}
            Button(String(localized: "common.save")) {
                let value = newName
                name = value
                Task { await onRename(device, value) }
            }
        } message: {
            Text(String(localized: "settings.sessions.renameSessionHint"))
        }
        .sheet(isPresented: $removing) {
            RemoveDeviceSheet(device: device) {
                await onRemoved?()
                dismiss()
            }
        }
    }
}

private struct RemoveDeviceSheet: View {
    let device: DeviceInfo
    let onRemoved: () async -> Void

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var password = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: WZ.Space.space5) {
                Text(L10n.format("settings.sessions.removeConfirm", "\(device.name ?? device.id)"))
                    .font(.wizard(WZ.FontSize.md))
                    .foregroundStyle(theme.textPrimary)
                if session.isOAuthAccount {
                    Text(String(localized: "settings.sessions.sessionNotSupported"))
                        .font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.textMuted)
                    Button(String(localized: "settings.account.manageAccount")) {
                        Task {
                            if let url = await session.accountManagementUrl() {
                                openURL(url)
                            }
                            dismiss()
                        }
                    }
                    .buttonStyle(PrimaryButtonStyle())
                } else {
                    SecureField("", text: $password, prompt: Text(String(localized: "settings.sessions.passwordPlaceholder")).foregroundColor(theme.textMuted))
                        .wizardField()
                    Button(String(localized: "settings.sessions.confirmRemove")) { Task { await remove() } }
                        .font(.wizard(WZ.FontSize.md, .semibold))
                        .foregroundStyle(theme.textOnAccent)
                        .frame(maxWidth: .infinity, minHeight: WZ.Space.space10)
                        .background(theme.danger, in: RoundedRectangle(cornerRadius: WizardTheme.radiusMd))
                        .disabled(busy || password.isEmpty)
                }
                if let error { StatusText(text: error) }
                Spacer()
            }
            .padding(WZ.Space.space6)
            .background(theme.bgSecondary)
            .navigationTitle(String(localized: "settings.sessions.removeSession"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(String(localized: "common.cancel")) { dismiss() } } }
        }
        .presentationDetents([.medium])
    }

    private func remove() async {
        busy = true; defer { busy = false }
        do {
            try await session.deleteDevices([device.id], password: password)
            await onRemoved()
            dismiss()
        } catch {
            self.error = String(localized: "settings.sessions.incorrectPassword")
        }
    }
}

struct RecoveryKeyEntrySheet: View {
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    @State private var key = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: WZ.Space.space5) {
                Text(String(localized: "settings.keyBackup.enterRecoveryKeyTitle"))
                    .font(.wizard(WZ.FontSize.xl, .bold))
                    .foregroundStyle(theme.textPrimary)
                Text(String(localized: "settings.encryption.enterRecoveryKeyNote"))
                    .font(.wizard(WZ.FontSize.md))
                    .foregroundStyle(theme.textMuted)
                TextField("", text: $key, prompt: Text("EsTc ...").foregroundColor(theme.textMuted), axis: .vertical)
                    .font(.system(size: WZ.SizeIcon.sm, design: .monospaced))
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .lineLimit(2...4)
                    .wizardField()
                Button(busy ? "..." : String(localized: "settings.keyBackup.restoreBtn")) {
                    Task {
                        busy = true; defer { busy = false }
                        do {
                            if try await session.recover(with: key) {
                                dismiss()
                            } else {
                                self.error = String(localized: "verification.session.backupOnly")
                            }
                        } catch {
                            self.error = String(localized: "settings.encryption.wrongKey")
                        }
                    }
                }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(busy || key.trimmingCharacters(in: .whitespaces).isEmpty)
                if let error { StatusText(text: error) }
                Spacer()
            }
            .padding(WZ.Space.space6)
            .background(theme.bgSecondary)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(String(localized: "common.cancel")) { dismiss() } } }
        }
        .presentationDetents([.medium])
    }
}

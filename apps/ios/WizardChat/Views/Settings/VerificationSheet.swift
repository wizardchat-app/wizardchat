import WizardChatCore
import SwiftUI

@MainActor
final class VerificationModel: ObservableObject, Identifiable {
    enum Start {
        case ownDevice
        case device(String)
        case user(id: String, name: String)
        case incoming(VerificationFlow)
    }

    enum Step {
        case starting, waitingForOtherDevice, waitingForEmojis
        case incoming(otherUser: String, isSelf: Bool)
        case compare([VerificationEmoji])
        case done, failed(String), cancelled
    }

    let id = UUID()
    let start: Start
    let otherUser: String?
    @Published var step = Step.starting
    private var flow: VerificationFlow?
    private var subscription: Subscription?
    private var begun = false
    private var accepted = false
    private var sasStarted = false
    private var sasAccepted = false

    init(_ start: Start) {
        self.start = start
        switch start {
        case .user(_, let name):
            otherUser = name
        case .incoming(let flow):
            otherUser = flow.isSelfVerification ? nil : flow.otherUserId
            step = .incoming(otherUser: flow.otherUserId, isSelf: flow.isSelfVerification)
        default:
            otherUser = nil
        }
    }

    func begin(client: WizardClient?) async {
        guard !begun else { return }
        begun = true
        do {
            let flow: VerificationFlow
            switch start {
            case .ownDevice:
                guard let client else { throw WizardError.notSignedIn }
                flow = try await client.requestSelfVerification()
            case .device(let deviceId):
                guard let client else { throw WizardError.notSignedIn }
                flow = try await client.requestDeviceVerification(deviceId: deviceId)
            case .user(let userId, _):
                guard let client else { throw WizardError.notSignedIn }
                flow = try await client.requestUserVerification(userId: userId)
            case .incoming(let incoming):
                flow = incoming
            }
            self.flow = flow
            subscription = flow.watch { [weak self] status in
                MainActor.assumeIsolated { self?.update(status) }
            }
        } catch {
            if case .user = start {
                step = .failed(L10n.format("common.error", error.localizedDescription))
            } else {
                step = .failed(error.localizedDescription)
            }
        }
    }

    func accept() {
        accepted = true
        step = .waitingForEmojis
        run { try await $0.accept() }
    }

    private func update(_ status: VerificationStatus) {
        switch status {
        case .requested:
            step = .waitingForOtherDevice
        case .incoming(let incoming):
            // Waits for Accept; a request you started never arrives as incoming
            if !accepted { step = .incoming(otherUser: incoming.otherUser, isSelf: incoming.isSelf) }
        case .ready:
            step = .waitingForEmojis
            // The side that sent the request starts comparing; answering one, wait for it
            if case .incoming = start { return }
            guard !sasStarted else { return }
            sasStarted = true
            run { try await $0.startSas() }
        case .sasIncoming:
            step = .waitingForEmojis
            guard !sasAccepted else { return }
            sasAccepted = true
            run { try await $0.acceptSas() }
        case .sasStarted, .confirmed: step = .waitingForEmojis
        case .emojis(let sas): step = .compare(sas.emojis)
        case .done: step = .done
        case .cancelled:
            if case .done = step { return }
            step = .cancelled
        }
    }

    private func run(_ action: @escaping (VerificationFlow) async throws -> Void) {
        guard let flow else { return }
        Task {
            do { try await action(flow) } catch {
                step = .failed(error.localizedDescription)
            }
        }
    }

    func confirm(_ matches: Bool) async {
        do {
            if matches { try await flow?.confirm() } else { try await flow?.mismatch() }
        } catch {
            step = .failed(error.localizedDescription)
        }
    }

    func cancel() async {
        if case .done = step {} else { try? await flow?.cancel() }
        subscription?.cancel()
    }
}

struct VerificationSheet: View {
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var model: VerificationModel
    @State private var fitHeight: CGFloat?

    private var title: String {
        if case .ownDevice = model.start { return String(localized: "settings.encryption.confirmWithDevice") }
        if model.otherUser != nil { return String(localized: "verification.verifyUser") }
        return String(localized: "verification.confirmDevice")
    }

    var body: some View {
        NavigationStack {
            ScrollView {
            VStack(spacing: WZ.Space.space6) {
                Text(title)
                    .font(.wizard(WZ.FontSize.xl, .bold))
                    .multilineTextAlignment(.center)
                switch model.step {
                case .starting, .waitingForOtherDevice:
                    ProgressView().tint(theme.accent)
                    Group {
                        if case .ownDevice = model.start {
                            Text(String(localized: "verification.otherDeviceHint"))
                        } else if let otherUser = model.otherUser {
                            Text(L10n.format("verification.waitingFor", otherUser))
                        } else {
                            Text(String(localized: "verification.waitingForOther"))
                        }
                    }
                    .foregroundStyle(theme.textMuted)
                    .multilineTextAlignment(.center)
                case .incoming(let otherUser, let isSelf):
                    Image("ph-shield-warning-regular").font(.system(size: WZ.SizeIcon.xxl)).foregroundStyle(theme.warningColor)
                    Text(isSelf ? L10n.format("verification.newSignInDetected", otherUser)
                                : L10n.format("verification.verificationRequestFrom", otherUser))
                        .multilineTextAlignment(.center)
                    HStack(spacing: WZ.Space.space4) {
                        Button(String(localized: "common.decline")) {
                            Task { await model.cancel() }
                            dismiss()
                        }
                        .buttonStyle(SecondaryButtonStyle())
                        Button(String(localized: "common.accept")) { model.accept() }
                            .buttonStyle(PrimaryButtonStyle())
                    }
                case .waitingForEmojis:
                    ProgressView().tint(theme.accent)
                    Text(String(localized: "verification.waitingForOtherDevice"))
                        .foregroundStyle(theme.textMuted)
                        .multilineTextAlignment(.center)
                case .compare(let emojis):
                    Text(model.otherUser.map { L10n.format("verification.compareEmojisUser", $0) }
                         ?? String(localized: "verification.compareEmojis"))
                        .foregroundStyle(theme.textMuted)
                        .multilineTextAlignment(.center)
                    VerificationEmojiGrid(emojis: emojis)
                    VStack(spacing: WZ.Space.space4) {
                        Button(String(localized: "verification.theyMatch")) { Task { await model.confirm(true) } }
                            .buttonStyle(PrimaryButtonStyle())
                        Button(String(localized: "verification.theyDontMatch")) { Task { await model.confirm(false) } }
                            .buttonStyle(SecondaryButtonStyle())
                    }
                case .done:
                    Image("ph-shield-check-regular").font(.system(size: WZ.SizeIcon.xxl)).foregroundStyle(theme.success)
                    Text(String(localized: "verification.complete")).font(.wizard(WZ.FontSize.lg, .bold))
                        .multilineTextAlignment(.center)
                    Text(model.otherUser.map { L10n.format("verification.userVerified", $0) }
                         ?? String(localized: "verification.deviceConfirmed"))
                        .foregroundStyle(theme.textMuted)
                        .multilineTextAlignment(.center)
                    Button(String(localized: "common.done")) { dismiss() }.buttonStyle(PrimaryButtonStyle())
                case .failed(let message):
                    Image("ph-x-circle-regular").font(.system(size: WZ.SizeIcon.xxl)).foregroundStyle(theme.error)
                    Text(message).multilineTextAlignment(.center)
                    Button(String(localized: "common.done")) { dismiss() }.buttonStyle(SecondaryButtonStyle())
                case .cancelled:
                    Image("ph-x-circle-regular").font(.system(size: WZ.SizeIcon.xxl)).foregroundStyle(theme.textMuted)
                    Text(String(localized: "verification.cancelled")).font(.wizard(WZ.FontSize.lg, .bold))
                        .multilineTextAlignment(.center)
                    Text(String(localized: "verification.cancelledNote"))
                        .foregroundStyle(theme.textMuted)
                        .multilineTextAlignment(.center)
                    Button(String(localized: "common.done")) { dismiss() }.buttonStyle(SecondaryButtonStyle())
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .font(.wizard(WZ.FontSize.md))
            .foregroundStyle(theme.textPrimary)
            .padding(.horizontal, WZ.Space.space7)
            .padding(.bottom, WZ.Space.space7)
            .padding(.top, isOver ? WZ.Space.space9 : WZ.Space.space4)
            .frame(maxWidth: .infinity)
            }
            .scrollBounceBehavior(.basedOnSize)
            .onScrollGeometryChange(for: CGFloat.self) { geometry in
                // The detent adds the bottom safe area itself
                (geometry.contentSize.height + geometry.contentInsets.top).rounded(.up)
            } action: { _, height in
                if height > 0 { fitHeight = height }
            }
            .background(theme.bgSecondary)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if !isOver {
                    ToolbarItem(placement: .cancellationAction) {
                        Button(String(localized: "common.cancel")) {
                            Task { await model.cancel() }
                            dismiss()
                        }
                    }
                }
            }
        }
        .presentationDetents([fitHeight.map { .height($0) } ?? .medium])
        .interactiveDismissDisabled(isWaitingOnYou)
        .task { await model.begin(client: session.client) }
    }

    private var isOver: Bool {
        switch model.step {
        case .done, .failed, .cancelled: return true
        default: return false
        }
    }

    /// Swiping away mid-comparison would leave the other device waiting, so Cancel is the way out
    private var isWaitingOnYou: Bool {
        switch model.step {
        case .incoming, .compare: return true
        default: return false
        }
    }
}

struct VerificationEmojiGrid: View {
    let emojis: [VerificationEmoji]
    @Environment(\.theme) private var theme
    @State private var width: CGFloat = 0

    private static let columns = 4

    var body: some View {
        VStack(spacing: WZ.Space.space6) {
            ForEach(Array(stride(from: 0, to: emojis.count, by: Self.columns)), id: \.self) { start in
                HStack(alignment: .top, spacing: 0) {
                    ForEach(start..<min(start + Self.columns, emojis.count), id: \.self) { cell(emojis[$0]) }
                }
            }
        }
        .frame(maxWidth: .infinity)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
    }

    private func cell(_ emoji: VerificationEmoji) -> some View {
        VStack(spacing: WZ.Space.space2) {
            Text(emoji.symbol).font(.system(size: WZ.SizeIcon.xxl))
            Text(emoji.description)
                .font(.wizard(WZ.FontSize.xs))
                .foregroundStyle(theme.textMuted)
                .multilineTextAlignment(.center)
                .lineLimit(2)
        }
        .frame(width: width / CGFloat(Self.columns))
    }
}

@MainActor
final class VerificationRequests: ObservableObject {
    @Published var presented: VerificationModel?
    private var subscription: Subscription?

    func start(client: WizardClient) {
        subscription = client.watchVerificationRequests { [weak self] flow in
            MainActor.assumeIsolated { self?.received(flow) }
        }
    }

    func stop() {
        subscription?.cancel()
        subscription = nil
        presented = nil
    }

    private func received(_ flow: VerificationFlow) {
        // Only the first status counts: whether the request is still waiting for an answer
        let first = FirstStatus()
        first.subscription = flow.watch { [weak self] status in
            MainActor.assumeIsolated {
                guard !first.seen else { return }
                first.seen = true
                first.subscription?.cancel()
                guard let self, case .incoming = status, self.presented == nil else { return }
                self.presented = VerificationModel(.incoming(flow))
            }
        }
    }

    private final class FirstStatus: @unchecked Sendable {
        var seen = false
        var subscription: Subscription?
    }
}

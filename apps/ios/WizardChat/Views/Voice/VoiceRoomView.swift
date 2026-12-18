import AVFoundation
import WizardChatCore
import SwiftUI

struct VoiceRoomView: View {
    let room: RoomSummary
    let client: WizardClient
    let onOpenChat: () -> Void

    @EnvironmentObject private var calls: CallManager
    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var notifier: MessageNotifier
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.theme) private var theme
    @Environment(\.railRoom) private var railRoom
    @Environment(\.dismiss) private var dismiss
    @Environment(\.voiceOpener) private var voiceOpener
    @State private var showSettings = false
    @State private var barWidth: CGFloat = 0
    @State private var leftCall = false

    private var inThisCall: Bool { calls.isInCall(roomId: room.id) }

    var body: some View {
        VStack(spacing: WZ.Space.space0) {
            if inThisCall, !leftCall {
                InCallView(room: room, onOpenChat: onOpenChat, onShowSettings: { showSettings = true })
            } else {
                Spacer()
            }
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { barWidth = $0 }
        .onChange(of: inThisCall) { was, now in
            if now {
                leftCall = false
            } else if was {
                leave()
                if case .failed = calls.state { reopenSheet() }
            }
        }
        .background(theme.bgSecondary.ignoresSafeArea())
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackgroundVisibility(.hidden, for: .navigationBar)
        .toolbar {
            if let railRoom {
                ToolbarItem(placement: .topBarLeading) {
                    Button(action: railRoom.showList) { Image("ph-caret-left-bold").foregroundStyle(theme.textPrimary) }
                        .accessibilityLabel(String(localized: "common.back"))
                }
            }
            if !inThisCall || leftCall {
                ToolbarItem(placement: .topBarLeading) {
                    Button { showSettings = true } label: {
                        RoomTitle(room: room, maxWidth: RoomTitle.maxWidth(barWidth: barWidth, buttons: 1, inPill: false),
                                  avatarSize: WZ.Size.touchTarget)
                            .fixedSize()
                            .padding(.trailing, WZ.Space.space2)
                            .padding(.leading, -WZ.Space.space2)
                            .frame(minHeight: WZ.Size.touchTarget)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint(String(localized: "timeline.showsRoomSettingsMembers"))
                }
                .glassBackgroundHidden()
                ToolbarItem(placement: .topBarTrailing) {
                    Button(action: onOpenChat) { Image("ph-chat-text-regular") }
                        .accessibilityLabel(String(localized: "room.openChat"))
                }
            }
        }
        .sheet(isPresented: $showSettings) {
            RoomSettingsView(room: room, client: client) { eventId in
                showSettings = false
                notifier.eventToFocus = (room.id, eventId)
                onOpenChat()
            }
        }
    }

    private func reopenSheet() {
        let open = voiceOpener
        let id = room.id
        Task {
            try? await Task.sleep(for: .milliseconds(600))
            open?(id)
        }
    }

    private func leave() {
        guard !leftCall else { return }
        leftCall = true
        if let railRoom { railRoom.showList() } else { dismiss() }
    }
}

struct CallControls: View {
    var onOpenChat: (() -> Void)?
    @EnvironmentObject private var calls: CallManager
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.theme) private var theme

    private var size: CGFloat { WZ.Space.space11 }
    @State private var audioRoutes = CallAudioRoutes.snapshot()

    var body: some View {
        Group {
            if let watch = calls.watch {
                WatchObserving(watch: watch) { row(watch: $0) }
            } else {
                row(watch: nil)
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: AVAudioSession.routeChangeNotification).receive(on: RunLoop.main)) { _ in
            audioRoutes = CallAudioRoutes.snapshot()
        }
        .padding(WZ.Space.space4)
        .floatingGlass(in: Capsule())
        .sensoryFeedback(.impact(weight: .light), trigger: calls.micMuted)
        .sensoryFeedback(.impact(weight: .light), trigger: calls.deafened)
        .sensoryFeedback(.impact(weight: .light), trigger: calls.handRaised)
        .sheet(isPresented: $showWatchSheet, onDismiss: {
            if startedWatch, let watch = calls.watch, watch.state != nil { watch.queueOpen = true }
            startedWatch = false
        }) {
            if let watch = calls.watch { WatchTogetherStartSheet(watch: watch) { startedWatch = true } }
        }
        .sheet(isPresented: $showSoundboard) { SoundboardSheet() }
        .onChange(of: calls.soundboardAllowed) { _, allowed in if !allowed { showSoundboard = false } }
        .task { await calls.refreshSoundboardAllowed() }
    }

    private func row(watch: WatchTogether?) -> some View {
        let watchRunning = watch?.state != nil
        return HStack(spacing: WZ.Space.space3) {
            if prefs.pushToTalk {
                PushToTalkButton(size: size, iconSize: WZ.SizeIcon.md)
            } else {
                control(calls.micMuted ? "ph-microphone-slash-regular" : "ph-microphone-regular", active: calls.micMuted,
                        label: calls.micMuted ? "call.unmute" : "call.mute") { calls.toggleMic() }
            }
            deafenControl
            control(calls.cameraOn ? "ph-video-camera-regular" : "ph-video-camera-slash-regular", active: false, highlighted: calls.cameraOn,
                    label: calls.cameraOn ? "call.cameraOn" : "call.cameraOff") { calls.toggleCamera() }
            if let watch, watchRunning {
                watchButton(watch)
            } else if calls.soundboard != nil, calls.soundboardAllowed {
                control("ph-vinyl-record-regular", active: false, label: "call.soundboard.title") { showSoundboard = true }
            }
            Menu {
                ControlGroup {
                    ForEach(CallReaction.all) { reaction in
                        Button(reaction.emoji) { calls.sendReaction(reaction) }
                    }
                }
                .controlGroupStyle(.palette)
                Button { calls.toggleHand() } label: {
                    calls.handRaised ? Label(menu: String(localized: "call.lowerHand"), icon: "ph-hand-regular")
                        : Label(menu: String(localized: "call.raiseHand"), icon: "ph-hand-regular")
                }
                Button { calls.toggleScreenShare() } label: {
                    calls.screenSharing ? Label(menu: String(localized: "call.stopShare"), icon: "ph-monitor-regular")
                        : Label(menu: String(localized: "call.shareScreen"), icon: "ph-monitor-arrow-up-regular")
                }
                if watch != nil, !watchRunning {
                    Button { showWatchSheet = true } label: {
                        Label(menu: String(localized: "call.watchTogether.name"), icon: "ph-youtube-logo-fill")
                    }
                }
                if watchRunning, calls.soundboard != nil, calls.soundboardAllowed {
                    Button { showSoundboard = true } label: {
                        Label(menu: String(localized: "call.soundboard.title"), icon: "ph-vinyl-record-regular")
                    }
                }
                if let onOpenChat {
                    Divider()
                    Button(action: onOpenChat) { Label(menu: String(localized: "room.openChat"), icon: "ph-chat-text-regular") }
                }
            } label: {
                Image(calls.handRaised ? "ph-hand-regular" : "ph-dots-three-bold")
                    .font(.system(size: WZ.SizeIcon.md, weight: .semibold))
                    .foregroundStyle(moreHighlighted ? theme.textOnAccent : theme.textPrimary)
                    .frame(width: size, height: size)
                    .background(moreHighlighted ? theme.accent : theme.fill, in: Circle())
            }
            .menuOrder(.fixed)
            // Menu icons in the text colour instead of the accent, like the message menu.
            .tint(theme.textPrimary)
            .accessibilityLabel(String(localized: "call.moreActionsHint"))
            Button {
                calls.leave()
            } label: {
                Image("ph-phone-x-regular")
                    .font(.system(size: WZ.SizeIcon.md, weight: .semibold))
                    .foregroundStyle(theme.textOnAccent)
                    .frame(width: size, height: size)
                    .background(theme.danger, in: Capsule())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(String(localized: "call.hangup"))
        }
    }

    @State private var showWatchSheet = false
    @State private var startedWatch = false
    @State private var showSoundboard = false

    private var moreHighlighted: Bool { calls.handRaised || calls.screenSharing }

    private func watchButton(_ watch: WatchTogether) -> some View {
        let running = watch.state != nil
        let participating = running && watch.watchingVideoId == watch.state?.videoId
        let label: String.LocalizationValue = !participating ? "call.watchTogether.name"
            : watch.stageFocused ? "call.watchTogether.queue.title" : "call.watchTogether.focus"
        return Button {
            if !running {
                showWatchSheet = true
            } else if !participating {
                watch.inviteHidden = false
                watch.focusRequest += 1
            } else if !watch.stageFocused {
                watch.focusRequest += 1
            } else {
                watch.queueOpen = true
            }
        } label: {
            Image(running ? "ph-youtube-logo-fill" : "ph-youtube-logo-regular")
                .font(.system(size: WZ.SizeIcon.md, weight: .semibold))
                .foregroundStyle(running ? Color.youtubeRed : theme.textPrimary)
                .frame(width: size, height: size)
                .background(theme.fill, in: Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(String(localized: label))
    }

    @ViewBuilder private var deafenControl: some View {
        let icon = calls.deafened ? "ph-speaker-slash-regular" : "ph-speaker-high-regular"
        let label: LocalizedStringKey = calls.deafened ? "call.undeafen" : "call.deafen"
        if audioRoutes.routes.count > 1 {
            Menu {
                AudioRoutePicker(snapshot: audioRoutes) { audioRoutes = CallAudioRoutes.snapshot() }
            } label: {
                glyph(icon, active: calls.deafened)
            } primaryAction: {
                calls.toggleDeafen()
            }
            .menuOrder(.fixed)
            .tint(theme.textPrimary)
            .accessibilityLabel(label)
        } else {
            control(icon, active: calls.deafened, label: label) { calls.toggleDeafen() }
        }
    }

    private func control(_ icon: String, active: Bool, highlighted: Bool = false, label: LocalizedStringKey,
                         action: @escaping () -> Void) -> some View {
        Button(action: action) {
            glyph(icon, active: active, highlighted: highlighted)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private func glyph(_ icon: String, active: Bool, highlighted: Bool = false) -> some View {
        Image(icon)
            .font(.system(size: WZ.SizeIcon.md, weight: .semibold))
            .foregroundStyle(active || highlighted ? theme.textOnAccent : theme.textPrimary)
            .frame(width: size, height: size)
            .background(active ? theme.danger : highlighted ? theme.accent : theme.fill, in: Circle())
    }
}

extension CallManager {
    var statusText: String {
        switch status {
        case .reconnecting: String(localized: "call.statusReconnecting")
        case .joiningSlow: String(localized: "call.joiningSlow")
        case .connected: String(localized: "call.statusConnected")
        case .joiningMedia, .joiningMembership: String(localized: "call.statusConnecting")
        }
    }

    func statusColor(_ theme: WizardTheme) -> Color {
        status == .connected ? theme.success : theme.warningColor
    }
}

struct CallBar: View {
    enum Style { case floating, accessory, inline }

    var style: Style = .floating
    let onOpen: () -> Void
    @EnvironmentObject private var calls: CallManager
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.theme) private var theme

    private var compact: Bool { style == .inline }

    private var statusText: String { calls.statusText }
    private var statusColor: Color { calls.statusColor(theme) }

    var body: some View {
        if let room = calls.room, calls.isInCall {
            HStack(spacing: compact ? WZ.Space.space2 : WZ.Space.space3) {
                Button(action: onOpen) {
                    HStack(spacing: compact ? WZ.Space.space4 : WZ.Space.space5) {
                        artwork(room)
                        VStack(alignment: .leading, spacing: WZ.Space.space0) {
                            Text(room.displayName)
                                .font(.wizard(compact ? WZ.FontSize.sm : WZ.FontSize.md, .semibold))
                                .foregroundStyle(theme.textPrimary)
                            Text(statusText)
                                .font(.wizard(compact ? WZ.FontSize.xs : WZ.FontSize.sm))
                                .foregroundStyle(statusColor)
                                .contentTransition(.opacity)
                        }
                        .lineLimit(1)
                        Spacer(minLength: 0)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(String(localized: "call.returnToCall"))
                .accessibilityValue("\(room.displayName), \(statusText)")
                .accessibilityAddTraits(.isButton)
                if prefs.pushToTalk {
                    PushToTalkButton(size: buttonSize, iconSize: iconSize, plain: true)
                } else {
                    glyph(calls.micMuted ? "ph-microphone-slash-regular" : "ph-microphone-regular",
                          color: calls.micMuted ? theme.danger : theme.textPrimary,
                          label: calls.micMuted ? "call.unmute" : "call.mute") { calls.toggleMic() }
                }
                if !compact {
                    glyph(calls.deafened ? "ph-speaker-slash-regular" : "ph-speaker-high-regular",
                          color: calls.deafened ? theme.danger : theme.textPrimary,
                          label: calls.deafened ? "call.undeafen" : "call.deafen") { calls.toggleDeafen() }
                    glyph("ph-phone-x-regular", color: theme.danger, label: "call.hangup") { calls.leave() }
                }
            }
            .padding(.leading, compact ? WZ.Space.space3 : WZ.Space.space4)
            .padding(.trailing, compact ? WZ.Space.space2 : WZ.Space.space3)
            .modifier(CallBarBackground(floating: style == .floating))
            .animation(.snappy(duration: WZ.MotionDuration.normal), value: calls.micMuted)
            .animation(.snappy(duration: WZ.MotionDuration.normal), value: calls.deafened)
        }
    }

    private func artwork(_ room: RoomSummary) -> some View {
        AvatarView(name: room.displayName, url: room.avatarUrl, id: room.avatarId,
                   size: compact ? WZ.SizeAvatar.sm : WZ.SizeControl.md, cornerRadius: WZ.Radius.md)
            .accessibilityHidden(true)
    }

    private func glyph(_ icon: String, color: Color, label: LocalizedStringKey, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(icon)
                .font(.system(size: iconSize, weight: .semibold))
                .foregroundStyle(color)
                .contentTransition(.symbolEffect(.replace))
                .frame(width: buttonSize, height: buttonSize)
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private var buttonSize: CGFloat { compact ? WZ.Space.space9 : WZ.SizeControl.md }
    private var iconSize: CGFloat { compact ? WZ.SizeIcon.sm : WZ.SizeIcon.md }
}

private struct CallBarBackground: ViewModifier {
    let floating: Bool

    func body(content: Content) -> some View {
        if floating {
            content
                .frame(height: WZ.Space.space11)
                .floatingGlass(in: Capsule())
        } else {
            content
        }
    }
}

@available(iOS 26.0, *)
struct CallAccessory: View {
    let onOpen: () -> Void
    @Environment(\.tabViewBottomAccessoryPlacement) private var placement

    var body: some View {
        CallBar(style: placement == .inline ? .inline : .accessory, onOpen: onOpen)
    }
}

struct ParticipantRow: View {
    let roomId: String
    @EnvironmentObject private var session: MatrixSession
    let userId: String
    @Environment(\.theme) private var theme
    @State private var name: String?
    @State private var avatarUrl: String?

    var body: some View {
        HStack(spacing: WZ.Space.space5) {
            AvatarView(name: name ?? userId, url: avatarUrl, id: userId, size: WZ.SizeAvatar.md)
            Text(name ?? userId)
                .font(.wizard(WZ.FontSize.lg, .medium))
                .foregroundStyle(theme.textPrimary)
                .lineLimit(1)
            Spacer()
        }
        .padding(.horizontal, WZ.Space.space5)
        .padding(.vertical, WZ.Space.space4)
        .task(id: userId) {
            let profile = await session.memberProfile(userId, in: roomId)
            name = profile.name
            avatarUrl = profile.avatarUrl
        }
    }
}

struct ParticipantStack: View {
    let roomId: String
    @EnvironmentObject private var session: MatrixSession
    let userIds: [String]
    @Environment(\.theme) private var theme

    var body: some View {
        HStack(spacing: -WZ.Space.space3) {
            ForEach(userIds.prefix(5), id: \.self) { userId in
                MiniAvatar(roomId: roomId, userId: userId)
                    .overlay(Circle().stroke(theme.bgPrimary, lineWidth: WZ.BorderWidth.thick))
            }
            if userIds.count > 5 {
                Text("+\(userIds.count - 5)")
                    .font(.wizard(WZ.FontSize.xs, .bold))
                    .foregroundStyle(theme.textMuted)
                    .padding(.leading, WZ.Space.space4)
            }
        }
    }
}

private struct MiniAvatar: View {
    let roomId: String
    @EnvironmentObject private var session: MatrixSession
    let userId: String
    @State private var name: String?
    @State private var url: String?

    var body: some View {
        AvatarView(name: name ?? userId, url: url, id: userId, size: WZ.SizeAvatar.xs)
            .task(id: userId) {
                let profile = await session.memberProfile(userId, in: roomId)
                name = profile.name
                url = profile.avatarUrl
            }
    }
}

struct PushToTalkButton: View {
    var size: CGFloat = WZ.Space.space10
    var iconSize: CGFloat = WZ.SizeIcon.sm
    var plain = false
    @EnvironmentObject private var calls: CallManager
    @Environment(\.theme) private var theme
    @GestureState private var pressing = false

    var body: some View {
        let talking = calls.talking
        Image("ph-microphone-regular")
            .font(.system(size: iconSize, weight: .semibold))
            .foregroundStyle(talking ? theme.textOnAccent : theme.textPrimary)
            .frame(width: size, height: size)
            .background(talking ? theme.success : plain ? .clear : theme.fill, in: Circle())
            .scaleEffect(talking ? 0.92 : 1)
            .contentShape(Circle())
            .gesture(DragGesture(minimumDistance: 0).updating($pressing) { _, state, _ in state = true })
            .onChange(of: pressing) { _, on in calls.setTalking(on) }
            .onDisappear { calls.setTalking(false) }
            .sensoryFeedback(.impact(weight: .light), trigger: talking)
            .animation(.snappy(duration: 0.15), value: talking)
            .accessibilityElement()
            .accessibilityLabel(String(localized: talking ? "call.talking" : "call.holdToTalk"))
            .accessibilityAddTraits(.isButton)
            .accessibilityAction { calls.setTalking(!calls.talking) }
    }
}

struct VoiceRoomSheet: View {
    let roomId: String
    @ObservedObject var roomList: RoomListModel
    let onOpen: (Route) -> Void

    @EnvironmentObject private var calls: CallManager
    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var notifier: MessageNotifier
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    @State private var showSettings = false
    @State private var showInvite = false
    @State private var showCallServer = false
    @State private var confirmSwitch = false
    @State private var detent = Self.compact
    @State private var joining = false

    private static let compact = PresentationDetent.height(WZ.Space.space12 * 4.5)

    var body: some View {
        Group {
            if let room = roomList.room(id: roomId) {
                lobby(room)
            } else {
                ProgressView().tint(theme.accent).frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(theme.bgSecondary.ignoresSafeArea())
        .presentationDetents([Self.compact, .medium, .large], selection: $detent)
        .onAppear {
            if roomList.room(id: roomId)?.callParticipants.isEmpty == false { detent = .medium }
        }
        .presentationDragIndicator(.visible)
        .presentationBackground(theme.bgSecondary)
        .sheet(isPresented: $showCallServer) { CallServerSheet() }
        .sheet(isPresented: $showInvite) { UserPickerView(mode: .invite(roomId)) {} }
        .sheet(isPresented: $showSettings) {
            if let room = roomList.room(id: roomId) {
                RoomSettingsView(room: room, client: roomList.client) { eventId in
                    showSettings = false
                    notifier.eventToFocus = (room.id, eventId)
                    openChat()
                }
            }
        }
        .onChange(of: calls.isInCall(roomId: roomId)) { _, now in
            guard now, joining else { return }
            onOpen(.room(roomId))
            dismiss()
        }
        .alert(String(localized: "room.switchVoiceRoom"), isPresented: $confirmSwitch) {
            Button(String(localized: "common.cancel"), role: .cancel) {}
            Button(String(localized: "room.switch")) { join() }
        } message: {
            Text(String(localized: "room.switchVoiceRoomMessage"))
        }
    }

    private func lobby(_ room: RoomSummary) -> some View {
        VStack(spacing: WZ.Space.space0) {
            header(room)
            ScrollView {
                VStack(spacing: WZ.Space.space6) {
                    if room.callParticipants.isEmpty {
                        empty
                    } else {
                        Text(L10n.format("call.inVoice", room.callParticipants.count))
                            .font(.wizard(WZ.FontSize.sm, .semibold))
                            .foregroundStyle(theme.textMuted)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        VStack(spacing: WZ.Space.space0) {
                            ForEach(room.callParticipants, id: \.self) { userId in
                                ParticipantRow(roomId: room.id, userId: userId)
                            }
                        }
                        .padding(.vertical, WZ.Space.space2)
                        .background(theme.fill, in: RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous))
                    }
                    notices(room)
                }
                .padding(.horizontal, WZ.Space.space8)
                .padding(.vertical, WZ.Space.space6)
                .frame(maxWidth: WZ.SizeDialog.md)
                .frame(maxWidth: .infinity)
            }
            .scrollBounceBehavior(.basedOnSize)
            footer(room)
        }
    }

    private func header(_ room: RoomSummary) -> some View {
        HStack(spacing: WZ.Space.space3) {
            circleButton("ph-x-regular", label: "common.close") { dismiss() }
            Button { showSettings = true } label: {
                RoomTitle(room: room, maxWidth: WZ.Size.sidebar * 0.6)
                    .fixedSize()
                    .padding(.leading, prefs.showRoomAvatars ? WZ.Space.space3 : WZ.Space.space6)
                    .padding(.trailing, WZ.Space.space6)
                    .padding(.vertical, WZ.Space.space2)
                    .frame(minHeight: WZ.Space.space11)
                    .floatingGlass(in: Capsule())
                    .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .accessibilityHint(String(localized: "timeline.showsRoomSettingsMembers"))
            Spacer(minLength: 0)
            circleButton("ph-user-plus-regular", label: "common.invite") { showInvite = true }
        }
        .padding(.horizontal, WZ.Space.space6)
        .padding(.top, WZ.Space.space8)
    }

    private var empty: some View {
        VStack(spacing: WZ.Space.space4) {
            Text(String(localized: "call.empty"))
                .font(.wizard(WZ.FontSize.md))
                .foregroundStyle(theme.textMuted)
        }
        .multilineTextAlignment(.center)
        .padding(.top, WZ.Space.space4)
    }

    @ViewBuilder
    private func notices(_ room: RoomSummary) -> some View {
        if case .failed(let message) = calls.state, calls.room?.id == room.id || calls.room == nil {
            Text(message).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.error).multilineTextAlignment(.center)
            if calls.failureNeedsCallServer {
                Button { showCallServer = true } label: {
                    Label(String(localized: "call.setCallServer"), image: "ph-gear-regular")
                }
                .buttonStyle(SecondaryButtonStyle())
            }
        }
        if room.inCallElsewhere {
            Text(String(localized: "call.inCallElsewhere"))
                .font(.wizard(WZ.FontSize.sm))
                .foregroundStyle(theme.textMuted)
                .multilineTextAlignment(.center)
        }
    }

    private func footer(_ room: RoomSummary) -> some View {
        HStack(spacing: WZ.Space.space4) {
            if !prefs.pushToTalk {
                circleButton(calls.micMuted ? "ph-microphone-slash-regular" : "ph-microphone-regular",
                             label: calls.micMuted ? "call.unmute" : "call.mute",
                             active: calls.micMuted, large: true) { calls.toggleMic() }
            }
            Button {
                if calls.isInCall { confirmSwitch = true } else { join() }
            } label: {
                Label(room.inCallElsewhere ? String(localized: "call.joinHere") : String(localized: "call.joinVoice"),
                      image: "ph-speaker-high-regular")
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(joining)
            circleButton("ph-chat-text-regular", label: "room.openChat", large: true) { openChat() }
        }
        .padding(.horizontal, WZ.Space.space6)
        .padding(.bottom, WZ.Space.space4)
        .sensoryFeedback(.impact(weight: .light), trigger: calls.micMuted)
    }

    private func circleButton(_ icon: String, label: LocalizedStringKey, active: Bool = false, large: Bool = false,
                              action: @escaping () -> Void) -> some View {
        let side = WZ.Space.space11
        return Button(action: action) {
            Image(icon)
                .font(.system(size: WZ.SizeIcon.md, weight: .semibold))
                .foregroundStyle(active ? theme.danger : theme.textPrimary)
                .frame(width: side, height: side)
                .floatingGlass(in: Circle())
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private func join() {
        guard let room = roomList.room(id: roomId) else { return }
        joining = true
        Task {
            await calls.join(room, session: session)
            joining = false
        }
    }

    private func openChat() {
        onOpen(.chat(roomId))
        dismiss()
    }
}

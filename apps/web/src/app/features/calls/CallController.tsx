import { useCallback, useEffect, useRef } from 'react';
import { useAtomValue, useSetAtom, useStore } from 'jotai';
import { useTranslation } from 'react-i18next';
import { CallMedia, type CallSnapshot, type LeaveReason } from '@/call/media';
import type { ActiveCall } from '@/call/activeCall';
import { BrowserCall, browserCallsAvailable } from '@/bridge/browserCall';
import {
  callServerOverrideAtom,
  callDevicesAtom,
  callVolumesAtom,
  callUserAudioAtom,
  callActionsAtom,
  callUiAtom,
  callSessionAtom,
  callPanelAtom,
  pendingCallRoomIdAtom,
  leavingCallRoomIdAtom,
  noiseFilterAtom,
  screenShareFpsAtom,
  pushToTalkModeAtom,
  showNonVideoParticipantsAtom,
  showOwnScreenShareAtom,
  browserCallsAtom,
  callWindowAtom,
  type CallPresentation,
} from '@/app/store/atoms/call';
import { currentRoomIdAtom } from '@/app/store/atoms/rooms';
import { settingsHighlightAtom, settingsOpenAtom, settingsPageAtom } from '@/app/store/atoms/ui';
import { deafenedAtom, micMutedAtom, soundboardVolumeAtom } from '@/app/store/atoms/settings';
import { useToast } from '@/app/hooks/useToast';
import { loopVoiceSound, playVoiceSound, type VoiceSound } from '@/app/features/voice/voiceSounds';
import { usePushToTalk } from '@/app/features/calls/usePushToTalk';
import { useScreenWakeLock } from './useScreenWakeLock';
import { AloneNotice } from './AloneNotice';
import { getMatrixClientOrNull, onSessionEnd } from '@/client/initMatrix';

const LEAVE_CONFIRM_TIMEOUT_MS = 30_000;

const IDLE_UI = {
  roomId: null,
  phase: 'idle' as const,
  presentation: 'hidden' as const,
  isMuted: false,
  isDeafened: false,
  isVideoMuted: false,
  isScreenSharing: false,
  isSpotlight: true,
  hideMembers: false,
};

function playParticipantSounds(previous: CallSnapshot, snap: CallSnapshot): void {
  if (previous.ring !== snap.ring) {
    if (snap.ring === 'declined') playVoiceSound('call-declined');
    if (snap.ring === 'unanswered') playVoiceSound('call-no-answer');
  }

  const others = (s: CallSnapshot) =>
    new Set(s.participants.filter((p) => !p.isLocal).map((p) => p.userId));
  const before = others(previous);
  const after = others(snap);
  if ([...after].some((userId) => !before.has(userId))) playVoiceSound('call-join');
  else if ([...before].some((userId) => !after.has(userId))) playVoiceSound('call-leave');

  const old = new Map(previous.participants.map((p) => [p.identity, p]));
  let sound: VoiceSound | null = null;
  for (const p of snap.participants) {
    const was = old.get(p.identity);
    if (p.screenShared !== (was?.screenShared ?? false)) {
      sound = p.screenShared ? 'screenshare-start' : 'screenshare-stop';
    } else if (!p.isLocal && p.handRaised && !was?.handRaised) {
      sound ??= 'raise-hand';
    } else if (!p.isLocal && p.reaction && p.reaction !== was?.reaction) {
      sound ??= 'reaction';
    }
  }
  if (sound) playVoiceSound(sound);
}

export function CallController() {
  const { t } = useTranslation();
  const store = useStore();
  const toast = useToast();
  const session = useAtomValue(callSessionAtom);
  const setSession = useSetAtom(callSessionAtom);
  const setUi = useSetAtom(callUiAtom);
  const setActions = useSetAtom(callActionsAtom);
  const setPanel = useSetAtom(callPanelAtom);
  const openSettings = useSetAtom(settingsOpenAtom);
  const setSettingsPage = useSetAtom(settingsPageAtom);
  const setSettingsHighlight = useSetAtom(settingsHighlightAtom);
  const openCallServerSettings = useCallback(() => {
    setSettingsPage('voice-video');
    setSettingsHighlight(t('settings.voiceVideo.callServer.title'));
    openSettings(true);
  }, [setSettingsPage, setSettingsHighlight, openSettings, t]);
  const openBrowserCallSettings = useCallback(() => {
    setSettingsPage('voice-video');
    setSettingsHighlight(t('settings.voiceVideo.browserCalls.title'));
    openSettings(true);
  }, [setSettingsPage, setSettingsHighlight, openSettings, t]);
  const currentRoomId = useAtomValue(currentRoomIdAtom);
  const sessionRef = useRef(session);
  const startingRef = useRef(false);
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const resetUi = useCallback(() => {
    setUi((prev) => ({ ...prev, ...IDLE_UI }));
    setPanel(null);
  }, [setUi, setPanel]);

  const start = useCallback(
    async (
      roomId: string,
      opts: { voiceOnly?: boolean; presentation?: CallPresentation; ring?: boolean } = {}
    ) => {
      const client = getMatrixClientOrNull();
      if (!client) return;
      const runStart = async () => {
        store.set(pendingCallRoomIdAtom, roomId);
        const inBrowser =
          browserCallsAvailable && store.get(browserCallsAtom) && !store.get(callWindowAtom);
        const presentation = inBrowser ? 'hidden' : (opts.presentation ?? 'room');
        const previous = sessionRef.current;
        const previousRoomId = store.get(callUiAtom).roomId;
        store.set(
          leavingCallRoomIdAtom,
          previous && previousRoomId !== roomId ? previousRoomId : null
        );
        if (previous) {
          sessionRef.current = null;
          setSession(null);
          setUi((prev) => ({ ...prev, roomId: null, phase: 'idle', incoming: null, presentation }));
          await previous.leave('switch');
        } else {
          setUi((prev) => ({ ...prev, incoming: null, presentation }));
        }

        const micMuted = store.get(micMutedAtom);
        const deafened = store.get(deafenedAtom);
        const voiceOnly = !!opts.voiceOnly;
        const next: ActiveCall = inBrowser
          ? new BrowserCall(client, roomId)
          : new CallMedia(client, roomId);
        next.onNotice = (kind, message) =>
          toast.error(
            t(kind === 'microphone' ? 'call.micFailed' : 'call.cameraFailed', { error: message })
          );
        next.soundboardVolume = () => store.get(soundboardVolumeAtom);
        sessionRef.current = next;
        for (const [userId, audio] of Object.entries(store.get(callUserAudioAtom))) {
          next.setUserVolume(userId, audio.volume);
          next.setUserMuted(userId, audio.muted);
          if (audio.streamVolume !== undefined) next.setStreamVolume(userId, audio.streamVolume);
        }
        setSession(next);
        store.set(showNonVideoParticipantsAtom, true);
        store.set(showOwnScreenShareAtom, false);
        setUi((prev) => ({
          ...prev,
          roomId,
          phase: 'joining',
          voiceOnly,
          isMuted: micMuted || deafened,
          isDeafened: deafened,
          isVideoMuted: true,
          isScreenSharing: false,
          // Discord starts in grid view
          isSpotlight: false,
          hideMembers: false,
          presentation,
        }));
        store.set(pendingCallRoomIdAtom, null);
        startingRef.current = false;

        try {
          await next.join({
            video: !voiceOnly,
            microphone: !micMuted,
            deafened,
            devices: store.get(callDevicesAtom),
            inputVolume: store.get(callVolumesAtom).input,
            noiseFilter: store.get(noiseFilterAtom),
            pushToTalk: store.get(pushToTalkModeAtom),
            outputVolume: store.get(callVolumesAtom).output,
            ring: !!opts.ring,
            serviceUrl: store.get(callServerOverrideAtom) ?? undefined,
          });
        } catch {
          // Reported through the session snapshot (phase 'error')
        }
      };

      if (startingRef.current || sessionRef.current?.roomId === roomId) return;
      startingRef.current = true;
      try {
        store.set(pendingCallRoomIdAtom, roomId);
        const supported =
          !!store.get(callServerOverrideAtom) || (await client.rtcSupported().catch(() => false));
        if (!supported) {
          store.set(pendingCallRoomIdAtom, null);
          toast.error(t('call.homeserverUnsupported'), {
            duration: 10000,
            actionLabel: t('call.setCallServer'),
            onClick: openCallServerSettings,
          });
          return;
        }
        await runStart();
      } finally {
        startingRef.current = false;
      }
    },
    [store, setSession, setUi, openCallServerSettings, toast, t]
  );

  const copyCallLog = useCallback(() => {
    const client = getMatrixClientOrNull();
    if (!client) return;
    void client
      .callLog()
      .then((log) => navigator.clipboard.writeText(log))
      .then(() => toast.success(t('call.logCopied')))
      .catch((error: unknown) => toast.error(String(error)));
  }, [toast, t]);

  const pushToTalkMode = useAtomValue(pushToTalkModeAtom);
  useEffect(() => {
    session?.setPushToTalk(pushToTalkMode);
  }, [session, pushToTalkMode]);

  const noiseFilter = useAtomValue(noiseFilterAtom);
  useEffect(() => {
    void session?.setNoiseFilter(noiseFilter).catch(() => {});
  }, [session, noiseFilter]);

  useEffect(() => {
    if (!session) return;
    let previous: CallSnapshot | null = null;
    let stopRingback: (() => void) | null = null;
    const quiet = !!session.inBrowser;
    const unsupportedKey = (fallback: string) =>
      store.get(callWindowAtom)
        ? 'call.window.unsupported'
        : browserCallsAvailable
          ? 'call.unsupportedBrowserCalls'
          : fallback;
    const sync = () => {
      const snap = session.getSnapshot();
      if (!quiet && snap.ring === 'ringing' && snap.phase !== 'left' && snap.phase !== 'error') {
        stopRingback ??= loopVoiceSound('ringback');
      } else if (stopRingback) {
        stopRingback();
        stopRingback = null;
      }
      if (snap.phase === 'error' || snap.phase === 'left') {
        if (snap.phase === 'error' && snap.error && (!quiet || snap.errorKind === 'browser')) {
          const wasJoined = previous?.phase === 'joined';
          const reason = (() => {
            switch (snap.errorKind) {
              case 'auth':
                return t('call.errorAuth');
              case 'membership':
                return t('call.errorMembership');
              case 'connection':
                return t('call.errorConnection');
              default:
                return snap.error;
            }
          })();
          const message =
            snap.errorKind === 'noSfu'
              ? t('call.noSfuBackup')
              : snap.errorKind === 'unsupported'
                ? t(unsupportedKey('call.unsupported'))
                : snap.errorKind === 'unsupportedEncryption'
                  ? t(unsupportedKey('call.unsupportedEncryption'))
                  : snap.errorKind === 'timeout'
                    ? t('call.joinTimeout')
                    : snap.errorKind === 'disconnected'
                      ? t('call.disconnected')
                      : snap.errorKind === 'replaced'
                        ? t('call.replaced')
                        : snap.errorKind === 'removed'
                          ? t('call.removed')
                          : snap.errorKind === 'browser'
                            ? t('call.browserFailed', { error: snap.error })
                            : wasJoined
                              ? t('call.failed', { error: reason })
                              : t('call.startFailed', { error: reason });
          toast.error(message, {
            duration: 10000,
            ...(snap.errorKind === 'noSfu'
              ? { actionLabel: t('call.setCallServer'), onClick: openCallServerSettings }
              : browserCallsAvailable &&
                  (snap.errorKind === 'unsupported' ||
                    snap.errorKind === 'unsupportedEncryption' ||
                    snap.errorKind === 'browser')
                ? { actionLabel: t('call.browserCallsAction'), onClick: openBrowserCallSettings }
                : { actionLabel: t('call.copyLog'), onClick: copyCallLog }),
          });
        }
        if (sessionRef.current === session) {
          sessionRef.current = null;
          setSession(null);
          resetUi();
        }
        return;
      }
      if (!quiet && previous && previous.phase !== 'joined' && snap.phase === 'joined') {
        playVoiceSound('call-join');
      }
      if (!quiet && previous?.phase === 'joined' && snap.phase === 'joined') {
        playParticipantSounds(previous, snap);
        if (previous.deafened !== snap.deafened) {
          playVoiceSound(snap.deafened ? 'deafen' : 'undeafen');
        } else if (previous.microphone !== snap.microphone) {
          playVoiceSound(snap.microphone ? 'unmute' : 'mute');
        }
        if (previous.camera !== snap.camera) {
          playVoiceSound(snap.camera ? 'camera-on' : 'camera-off');
        }
      }
      previous = snap;
      setUi((prev) =>
        prev.roomId !== snap.roomId
          ? prev
          : snap.phase !== 'joined'
            ? { ...prev, phase: 'joining' }
            : {
                ...prev,
                phase: 'joined',
                isMuted: !snap.microphone,
                isDeafened: snap.deafened,
                isVideoMuted: !snap.camera,
                isScreenSharing: snap.screenshare,
              }
      );
    };
    sync();
    const unsubscribe = session.subscribe(sync);
    return () => {
      unsubscribe();
      stopRingback?.();
    };
  }, [
    session,
    store,
    setSession,
    setUi,
    resetUi,
    toast,
    t,
    copyCallLog,
    openCallServerSettings,
    openBrowserCallSettings,
  ]);

  const endCall = useCallback(
    (reason: LeaveReason) => {
      const current = sessionRef.current;
      if (current) playVoiceSound('call-leave');
      store.set(leavingCallRoomIdAtom, current ? store.get(callUiAtom).roomId : null);
      sessionRef.current = null;
      setSession(null);
      resetUi();
      void current?.leave(reason);
    },
    [setSession, resetUi, store]
  );
  const hangup = useCallback(() => endCall('hangup'), [endCall]);

  const leavingRoomId = useAtomValue(leavingCallRoomIdAtom);
  useEffect(() => {
    if (!leavingRoomId) return;
    const timer = setTimeout(
      () => store.set(leavingCallRoomIdAtom, null),
      LEAVE_CONFIRM_TIMEOUT_MS
    );
    return () => clearTimeout(timer);
  }, [leavingRoomId, store]);

  const run = useCallback(
    (action: (s: ActiveCall, snap: CallSnapshot) => Promise<void>) => {
      const current = sessionRef.current;
      if (!current) return;
      action(current, current.getSnapshot()).catch((err: unknown) =>
        toast.error(err instanceof Error ? err.message : String(err))
      );
    },
    [toast]
  );

  const setMicrophone = useCallback(
    (enabled: boolean) => run((s) => s.setMicrophone(enabled)),
    [run]
  );
  const setTransmitting = useCallback((on: boolean) => {
    sessionRef.current?.setTransmitting(on);
  }, []);
  const toggleMute = useCallback(
    () =>
      run((s, snap) => {
        // Until joined the snapshot has no microphone yet; the preferences say what join will do
        const joined = snap.phase === 'joined';
        const enable = joined
          ? !snap.microphone
          : store.get(micMutedAtom) || store.get(deafenedAtom);
        store.set(micMutedAtom, !enable);
        if (enable) store.set(deafenedAtom, false); // unmuting undeafens
        if (!joined)
          setUi((prev) => ({ ...prev, isMuted: !enable, isDeafened: !enable && prev.isDeafened }));
        return s.setMicrophone(enable);
      }),
    [run, store, setUi]
  );
  const toggleDeafen = useCallback(
    () =>
      run(async (s, snap) => {
        const joined = snap.phase === 'joined';
        const deafen = !(joined ? snap.deafened : store.get(deafenedAtom));
        store.set(deafenedAtom, deafen);
        if (!joined) {
          const muted = deafen || store.get(micMutedAtom);
          setUi((prev) => ({ ...prev, isMuted: muted, isDeafened: deafen }));
        }
        await s.setDeafened(deafen);
        if (!deafen && !store.get(micMutedAtom)) await s.setMicrophone(true);
      }),
    [run, store, setUi]
  );
  const toggleVideo = useCallback(() => run((s, snap) => s.setCamera(!snap.camera)), [run]);
  const toggleScreenshare = useCallback(
    () => run((s, snap) => s.setScreenShare(!snap.screenshare, store.get(screenShareFpsAtom))),
    [run, store]
  );
  const setSpotlight = useCallback(
    (spotlight: boolean) => setUi((prev) => ({ ...prev, isSpotlight: spotlight })),
    [setUi]
  );
  const openReactions = useCallback(
    () => setPanel((p) => (p === 'reactions' ? null : 'reactions')),
    [setPanel]
  );
  const openSoundboard = useCallback(
    () => setPanel((p) => (p === 'soundboard' ? null : 'soundboard')),
    [setPanel]
  );
  const setPresentation = useCallback(
    (presentation: CallPresentation) => {
      if (store.get(callWindowAtom) || sessionRef.current?.inBrowser) return;
      setUi((prev) => ({ ...prev, presentation }));
    },
    [setUi, store]
  );

  usePushToTalk(session ? setTransmitting : null);
  useScreenWakeLock(!!session);

  const roomId = useAtomValue(callUiAtom).roomId;
  useEffect(() => {
    if (roomId === null || currentRoomId === roomId) return;
    setUi((prev) =>
      prev.presentation === 'fullscreen' ? { ...prev, presentation: 'room' } : prev
    );
  }, [roomId, currentRoomId, setUi]);

  useEffect(() => {
    setActions({
      start,
      hangup,
      toggleMute,
      setMicrophone,
      toggleDeafen,
      toggleVideo,
      toggleScreenshare,
      setSpotlight,
      openReactions,
      openSoundboard,
      setPresentation,
      copyCallLog,
    });
    return () => setActions(null);
  }, [
    copyCallLog,
    start,
    hangup,
    toggleMute,
    setMicrophone,
    toggleDeafen,
    toggleVideo,
    toggleScreenshare,
    setSpotlight,
    openReactions,
    openSoundboard,
    setPresentation,
    setActions,
  ]);

  useEffect(
    () =>
      onSessionEnd(async () => {
        const current = sessionRef.current;
        if (!current) return;
        sessionRef.current = null;
        setSession(null);
        resetUi();
        await current.leave('signedOut');
      }),
    [setSession, resetUi]
  );

  useEffect(() => {
    const onUnload = () => void sessionRef.current?.leave('unload');
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);

  if (session?.inBrowser) return null;
  return <AloneNotice session={session} onLeave={() => endCall('alone')} />;
}

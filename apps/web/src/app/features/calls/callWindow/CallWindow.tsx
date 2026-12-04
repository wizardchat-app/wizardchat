import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { getDefaultStore, useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import { SpeakerHighIcon } from '@phosphor-icons/react';
import { WizardClient } from '@wizardchat/core';
import i18n from '@/i18n';
import { connectLoopback, type LoopbackLink } from '@/core/rpc/loopback';
import { adoptClient } from '@/client/initMatrix';
import { setStoredUserId } from '@/const/accountStorage';
import { STORAGE_KEY_LANGUAGE } from '@/const/storageKeys';
import type { ActiveCall } from '@/call/activeCall';
import type { AppMessage, BrowserCallRequest, CallWindowMessage } from '@/bridge/browserCall';
import { leavesSettled, type CallSnapshot } from '@/call/media';
import { DataSync, useRoom } from '@/app/data';
import { currentRoomIdAtom } from '@/app/store/atoms/rooms';
import {
  callActionsAtom,
  callDevicesAtom,
  callServerOverrideAtom,
  callSessionAtom,
  callUserAudioAtom,
  callVolumesAtom,
  callWindowAtom,
  noiseFilterAtom,
  pushToTalkModeAtom,
  screenShareFpsAtom,
  shareScreenAudioAtom,
} from '@/app/store/atoms/call';
import {
  deafenedAtom,
  keybindsAtom,
  micMutedAtom,
  preferencesAtom,
  soundboardVolumeAtom,
} from '@/app/store/atoms/settings';
import { useApplyTheme } from '@/theme/useApplyTheme';
import { ToastContainer } from '@/app/components/Toast';
import { CallContainer, CallContainerProvider } from '@/app/features/calls/CallContainer';
import { CallLayer } from '@/app/features/calls/CallLayer';
import { CallController } from '@/app/features/calls/CallController';
import { WatchTogetherController } from '@/app/features/calls/watchTogether/WatchTogetherController';
import * as headerCss from '@/app/features/timeline/RoomHeader.css';
import * as css from './CallWindow.css';

const SNAPSHOT_INTERVAL_MS = 100;

const COMMANDS = new Set<string>([
  'leave',
  'ringAgain',
  'setStreamVolume',
  'setMicrophone',
  'setPushToTalk',
  'setTransmitting',
  'setInputVolume',
  'setOutputVolume',
  'setNoiseFilter',
  'sendReaction',
  'setHandRaised',
  'setDeafened',
  'setCamera',
  'setScreenShare',
  'setScreenShareFps',
  'switchDevice',
  'startAudio',
  'setUserVolume',
  'setUserMuted',
  'setWatchingScreen',
  'setCameraHidden',
  'playSound',
  'prefetchSound',
  'sendData',
]);

function plain(snapshot: CallSnapshot): CallSnapshot {
  return {
    ...snapshot,
    participants: snapshot.participants.map((p) => ({ ...p, camera: null, screen: null })),
  };
}

function SettingsPrimer() {
  useAtomValue(micMutedAtom);
  useAtomValue(deafenedAtom);
  useAtomValue(preferencesAtom);
  useAtomValue(keybindsAtom);
  useAtomValue(callDevicesAtom);
  useAtomValue(callVolumesAtom);
  useAtomValue(noiseFilterAtom);
  useAtomValue(pushToTalkModeAtom);
  useAtomValue(callServerOverrideAtom);
  useAtomValue(callUserAudioAtom);
  useAtomValue(screenShareFpsAtom);
  useAtomValue(shareScreenAudioAtom);
  useAtomValue(soundboardVolumeAtom);
  return null;
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div className={css.notice}>
      <h1 className={css.noticeTitle}>{title}</h1>
      <p className={css.noticeBody}>{body}</p>
    </div>
  );
}

function CallWindow({
  link,
  client,
  request,
}: {
  link: LoopbackLink;
  client: WizardClient;
  request: BrowserCallRequest;
}) {
  const { t } = useTranslation();
  const store = getDefaultStore();
  const actions = useAtomValue(callActionsAtom);
  const session = useAtomValue(callSessionAtom);
  const room = useRoom(request.roomId);
  const [ended, setEnded] = useState(false);
  const started = useRef(false);
  const hadSession = useRef(false);
  const queued = useRef<Extract<AppMessage, { type: 'command' }>[]>([]);

  useApplyTheme();

  useEffect(() => {
    document.title = room?.name ? `${room.name} · WizardChat` : 'WizardChat';
  }, [room?.name]);

  useEffect(() => {
    if (!actions || started.current) return;
    started.current = true;
    void actions
      .start(request.roomId, {
        voiceOnly: request.voiceOnly,
        ring: request.ring,
        presentation: 'fullscreen',
      })
      .finally(() => {
        if (hadSession.current || store.get(callSessionAtom)) return;
        setEnded(true);
        link.send({ type: 'ended' } satisfies CallWindowMessage);
      });
  }, [actions, request, link, store]);

  useEffect(() => {
    const run = (current: ActiveCall, message: Extract<AppMessage, { type: 'command' }>) => {
      const reply = (error?: string) =>
        link.send({ type: 'reply', id: message.id, error } satisfies CallWindowMessage);
      if (!COMMANDS.has(message.method)) {
        reply(`unknown command ${message.method}`);
        return;
      }
      const method = (current as unknown as Record<string, (...args: unknown[]) => unknown>)[
        message.method
      ];
      Promise.resolve()
        .then(() => method.apply(current, message.args))
        .then(
          () => reply(),
          (error: unknown) => reply(error instanceof Error ? error.message : String(error))
        );
    };
    link.onControl((data) => {
      const message = data as AppMessage;
      if (message.type === 'focus') {
        window.focus();
        return;
      }
      const current = store.get(callSessionAtom);
      if (current) run(current, message);
      else queued.current.push(message);
    });
    link.onEnd((appGone) => {
      const current = store.get(callSessionAtom);
      if (current) void current.leave(appGone ? 'unload' : 'hangup').catch(() => {});
      else setEnded(true);
    });
    return store.sub(callSessionAtom, () => {
      const current = store.get(callSessionAtom);
      if (!current) return;
      for (const message of queued.current.splice(0)) run(current, message);
    });
  }, [link, store]);

  useEffect(() => {
    if (!session) {
      if (!hadSession.current) return;
      setEnded(true);
      void leavesSettled().then(() => {
        link.send({ type: 'ended' } satisfies CallWindowMessage);
        link.close();
        window.close();
      });
      return;
    }
    hadSession.current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const send = () =>
      link.send({
        type: 'snapshot',
        snapshot: plain(session.getSnapshot()),
      } satisfies CallWindowMessage);
    send();
    const unsubscribe = session.subscribe(() => {
      const phase = session.getSnapshot().phase;
      if (phase === 'left' || phase === 'error') {
        clearTimeout(timer);
        timer = undefined;
        send();
        return;
      }
      timer ??= setTimeout(() => {
        timer = undefined;
        send();
      }, SNAPSHOT_INTERVAL_MS);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [session, link]);

  if (ended) {
    return (
      <>
        <Notice title={t('call.window.endedTitle')} body={t('call.window.endedBody')} />
        <ToastContainer />
      </>
    );
  }

  return (
    <CallContainerProvider>
      <main className={css.window}>
        <header className={headerCss.header}>
          <SpeakerHighIcon size={20} className={headerCss.roomIcon} />
          <span className={headerCss.roomName}>{room?.name ?? ''}</span>
        </header>
        <CallContainer />
        <CallLayer client={client} />
        <CallController />
        <WatchTogetherController />
      </main>
      <ToastContainer />
    </CallContainerProvider>
  );
}

export async function startCallWindow() {
  const element = document.getElementById('root');
  if (!element) throw new Error('Root element not found');
  const root = createRoot(element);
  const params = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', `${location.pathname}${location.search}`);

  let link: LoopbackLink;
  try {
    link = await connectLoopback(
      `ws://127.0.0.1:${params.get('port') ?? ''}/call?token=${params.get('token') ?? ''}`
    );
  } catch {
    root.render(
      <Notice title={i18n.t('call.window.expiredTitle')} body={i18n.t('call.window.expiredBody')} />
    );
    return;
  }

  const request = link.hello.request as BrowserCallRequest;
  for (const [key, value] of Object.entries(request.settings)) localStorage.setItem(key, value);
  const language = localStorage.getItem(STORAGE_KEY_LANGUAGE);
  if (language) await i18n.changeLanguage(language);

  const client = new WizardClient(link.hello.client);
  adoptClient(client);
  setStoredUserId(client.userId());
  const store = getDefaultStore();
  store.set(callWindowAtom, true);
  store.set(currentRoomIdAtom, request.roomId);

  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: 30_000, retry: 2, refetchOnWindowFocus: false } },
  });
  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SettingsPrimer />
          <DataSync client={client} />
          <CallWindow link={link} client={client} request={request} />
        </MemoryRouter>
      </QueryClientProvider>
    </StrictMode>
  );
}

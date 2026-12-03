import { invoke } from '@tauri-apps/api/core';
import { isE2EESupported } from 'livekit-client';
import type { WizardClient } from '@wizardchat/core';
import type { ActiveCall } from '@/call/activeCall';
import type {
  CallErrorKind,
  CallSnapshot,
  DeviceKind,
  JoinOptions,
  LeaveReason,
  NoiseFilter,
  ScreenShareFps,
} from '@/call/media';
import {
  STORAGE_KEY_CALL_SERVER,
  STORAGE_KEY_CALL_USER_AUDIO,
  STORAGE_KEY_CALL_VOLUMES,
  STORAGE_KEY_DEAFENED,
  STORAGE_KEY_DEVELOPER_MODE,
  STORAGE_KEY_KEYBINDS,
  STORAGE_KEY_LANGUAGE,
  STORAGE_KEY_MESSAGE_LAYOUT,
  STORAGE_KEY_MIC_MUTED,
  STORAGE_KEY_NOISE_FILTER,
  STORAGE_KEY_PREFERENCES,
  STORAGE_KEY_SCREEN_SHARE_FPS,
  STORAGE_KEY_SHARE_SCREEN_AUDIO,
  STORAGE_KEY_THEME,
  STORAGE_KEY_THEME_MODE,
  STORAGE_KEY_WATCH_VOLUME,
  STORAGE_KEY_YOUTUBE_CONSENT,
} from '@/const/storageKeys';
import { isDesktop } from './desktop';
import { onDesktopEvent } from './desktopApi';

const OPEN_TIMEOUT_MS = 90_000;
const LEAVE_TIMEOUT_MS = 5_000;

const SHARED_SETTINGS = [
  STORAGE_KEY_THEME,
  STORAGE_KEY_THEME_MODE,
  STORAGE_KEY_MESSAGE_LAYOUT,
  STORAGE_KEY_PREFERENCES,
  STORAGE_KEY_KEYBINDS,
  STORAGE_KEY_LANGUAGE,
  STORAGE_KEY_DEVELOPER_MODE,
  STORAGE_KEY_MIC_MUTED,
  STORAGE_KEY_DEAFENED,
  STORAGE_KEY_CALL_SERVER,
  STORAGE_KEY_CALL_USER_AUDIO,
  STORAGE_KEY_CALL_VOLUMES,
  STORAGE_KEY_NOISE_FILTER,
  STORAGE_KEY_SHARE_SCREEN_AUDIO,
  STORAGE_KEY_SCREEN_SHARE_FPS,
  STORAGE_KEY_WATCH_VOLUME,
  STORAGE_KEY_YOUTUBE_CONSENT,
];

export const webviewCanCall = typeof RTCPeerConnection !== 'undefined' && isE2EESupported();

export const browserCallsAvailable = isDesktop && !webviewCanCall;

export interface BrowserCallRequest {
  roomId: string;
  voiceOnly: boolean;
  ring: boolean;
  settings: Record<string, string>;
}

export type CallWindowMessage =
  | { type: 'snapshot'; snapshot: CallSnapshot }
  | { type: 'reply'; id: number; error?: string }
  | { type: 'ended' };

export type AppMessage =
  { type: 'command'; id: number; method: string; args: unknown[] } | { type: 'focus' };

type Incoming = CallWindowMessage | { type: 'connected' } | { type: 'closed' };

function sharedSettings(): Record<string, string> {
  const settings: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !SHARED_SETTINGS.some((k) => key === k || key.startsWith(`${k}::`))) continue;
    const value = localStorage.getItem(key);
    if (value !== null) settings[key] = value;
  }
  return settings;
}

export class BrowserCall implements ActiveCall {
  readonly inBrowser = true;
  onNotice?: ActiveCall['onNotice'];
  soundboardVolume: () => number = () => 1;
  private snapshot: CallSnapshot;
  private listeners = new Set<() => void>();
  private replies = new Map<number, { resolve: () => void; reject: (error: Error) => void }>();
  private nextId = 1;
  private stopListening: (() => void) | null = null;
  private openTimer?: ReturnType<typeof setTimeout>;
  private finished = false;

  constructor(
    private readonly client: WizardClient,
    readonly roomId: string
  ) {
    this.snapshot = {
      roomId,
      phase: 'joining',
      error: null,
      errorKind: null,
      encrypted: false,
      microphone: false,
      camera: false,
      deafened: false,
      screenshare: false,
      screenShareFps: 30,
      handRaised: false,
      pushToTalk: false,
      participants: [],
      ring: null,
      status: 'joiningMedia',
    };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  private patch(change: Partial<CallSnapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((listener) => listener());
  }

  private finish(change: Partial<CallSnapshot> = { phase: 'left' }) {
    if (this.finished) return;
    this.finished = true;
    clearTimeout(this.openTimer);
    this.stopListening?.();
    this.stopListening = null;
    this.replies.forEach(({ reject }) => reject(new Error('the call ended')));
    this.replies.clear();
    this.patch(change);
  }

  private fail(kind: CallErrorKind, message: string) {
    void invoke('browser_call_close').catch(() => {});
    this.finish({ phase: 'error', errorKind: kind, error: message });
  }

  private onMessage(message: Incoming) {
    if (this.finished) return;
    switch (message.type) {
      case 'connected':
        clearTimeout(this.openTimer);
        break;
      case 'snapshot':
        if (message.snapshot.phase === 'left' || message.snapshot.phase === 'error') {
          void invoke('browser_call_close').catch(() => {});
          this.finish(message.snapshot);
        } else {
          this.patch(message.snapshot);
        }
        break;
      case 'reply': {
        const reply = this.replies.get(message.id);
        this.replies.delete(message.id);
        if (message.error) reply?.reject(new Error(message.error));
        else reply?.resolve();
        break;
      }
      case 'ended':
      case 'closed':
        this.finish();
        break;
    }
  }

  private send(message: AppMessage) {
    return invoke('browser_call_send', { message });
  }

  private command(method: string, ...args: unknown[]): Promise<void> {
    if (this.finished) return Promise.resolve();
    const id = this.nextId++;
    return new Promise<void>((resolve, reject) => {
      this.replies.set(id, { resolve, reject });
      this.send({ type: 'command', id, method, args }).catch((error: unknown) => {
        this.replies.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      });
    });
  }

  async join(options: JoinOptions) {
    this.stopListening = onDesktopEvent<Incoming>('browser-call', (message) =>
      this.onMessage(message)
    );
    const request: BrowserCallRequest = {
      roomId: this.roomId,
      voiceOnly: !options.video,
      ring: options.ring,
      settings: sharedSettings(),
    };
    try {
      await invoke('browser_call_open', { client: await this.client.ready, request });
    } catch (error) {
      this.fail('browser', String(error));
      return;
    }
    if (this.finished) return;
    this.openTimer = setTimeout(
      () => this.fail('browser', 'The call window did not open'),
      OPEN_TIMEOUT_MS
    );
  }

  showWindow() {
    void this.send({ type: 'focus' }).catch(() => {});
  }

  async leave(reason: LeaveReason = 'hangup') {
    if (this.finished) return;
    const left = this.command('leave', reason).catch(() => {});
    this.finish();
    await Promise.race([left, new Promise((resolve) => setTimeout(resolve, LEAVE_TIMEOUT_MS))]);
    await invoke('browser_call_close').catch(() => {});
  }

  ringAgain = () => this.command('ringAgain');
  setStreamVolume = (userId: string, volume: number) =>
    void this.command('setStreamVolume', userId, volume);
  setMicrophone = (enabled: boolean) => this.command('setMicrophone', enabled);
  setPushToTalk = (enabled: boolean) => void this.command('setPushToTalk', enabled);
  setTransmitting = (transmitting: boolean) => void this.command('setTransmitting', transmitting);
  setInputVolume = (volume: number) => this.command('setInputVolume', volume);
  setOutputVolume = (volume: number) => void this.command('setOutputVolume', volume);
  setNoiseFilter = (filter: NoiseFilter) => this.command('setNoiseFilter', filter);
  sendReaction = (emoji: string, name: string) => this.command('sendReaction', emoji, name);
  setHandRaised = (raised: boolean) => this.command('setHandRaised', raised);
  setDeafened = (deafened: boolean) => this.command('setDeafened', deafened);
  setCamera = (enabled: boolean) => this.command('setCamera', enabled);
  setScreenShare = (enabled: boolean, fps: ScreenShareFps = 30) =>
    this.command('setScreenShare', enabled, fps);
  setScreenShareFps = (fps: ScreenShareFps) => this.command('setScreenShareFps', fps);
  switchDevice = (kind: DeviceKind, deviceId: string) =>
    this.command('switchDevice', kind, deviceId);
  startAudio = () => this.command('startAudio');
  setUserVolume = (userId: string, volume: number) =>
    void this.command('setUserVolume', userId, volume);
  setUserMuted = (userId: string, muted: boolean) =>
    void this.command('setUserMuted', userId, muted);
  setWatchingScreen = (identity: string, watch: boolean) =>
    void this.command('setWatchingScreen', identity, watch);
  setCameraHidden = (identity: string, hidden: boolean) =>
    void this.command('setCameraHidden', identity, hidden);
  playSound = (url: string, shortcode: string, emoji?: string | null) =>
    this.command('playSound', url, shortcode, emoji);
  prefetchSound = (url: string) => void this.command('prefetchSound', url);
  sendData = (topic: string, payload: unknown) => this.command('sendData', topic, payload);
  onData = () => () => undefined;
  getActiveDevice = (): string | undefined => undefined;
}

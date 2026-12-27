/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly APP_VERSION: string;
  readonly APP_BUILD: number;
  readonly APP_HOME_URL: string;
  readonly GIF_API_URL: string;
  readonly DESKTOP: boolean;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface DesktopSource {
  id: string;
  name: string;
  display_id: string;
  thumbnail: { dataUrl: string };
  appIcon: string | null;
}

interface DesktopAPI {
  showNotification?: (payload: {
    title: string;
    body: string;
    icon?: string;
    silent?: boolean;
    roomUrl?: string;
  }) => Promise<boolean>;
  onOpenRoom?: (cb: (url: string) => void) => void;
  /** Flashes the taskbar entry or bounces the dock icon until the window is focused or `false` */
  requestAttention?: (on: boolean) => void;
  getPendingRoom?: () => Promise<string | null>;
  setUnread?: (unread: boolean, iconUrl: string) => void;
  getAppVersion?: () => Promise<string>;
  setGlobalKey?: (
    id: string,
    code: string | null
  ) => Promise<'active' | 'taken' | 'no-permission' | 'unsupported'>;
  onGlobalKey?: (cb: (id: string, down: boolean) => void) => () => void;
  systemShortcuts?: (codes: Record<string, string>) => Promise<SystemShortcuts | null>;
  onSystemShortcuts?: (cb: (shortcuts: SystemShortcuts) => void) => () => void;
  /** Keeps the display on natively, as the webview's Wake Lock API isn't everywhere */
  setKeepAwake?: (on: boolean) => Promise<void>;
  /** `seesInput` is false when the system only reports the lock screen */
  watchSystemIdle?: (afterMs: number) => Promise<{ seesInput: boolean; away: boolean }>;
  onSystemAway?: (cb: (away: boolean) => void) => () => void;
  getPushToTalkPermission?: () => Promise<boolean>;
  requestPushToTalkPermission?: () => Promise<boolean>;
  getDesktopSources?: (options: {
    types: string[];
    thumbnailSize?: { width: number; height: number };
  }) => Promise<DesktopSource[]>;
  openScreenCaptureSettings?: () => Promise<void>;
  onOpenDesktopPicker?: (cb: () => void) => () => void;
  selectDesktopSource?: (source: Record<string, unknown> | null) => void;
  /** Whether the in-app picker offers sharing system audio */
  screenShareAudioSupported?: () => Promise<boolean>;
  /** Native capture with the in-app picker; undefined when this platform has none */
  startScreenShare?: (quality: import('@/call/screenShareQuality').ScreenShareQuality) => Promise<
    | {
        video: MediaStreamTrack;
        audio: MediaStreamTrack | null;
        quality: import('@/call/screenShareQuality').ScreenShareQuality;
        setQuality(quality: import('@/call/screenShareQuality').ScreenShareQuality): void;
        stop(): void;
      }
    | null
    | undefined
  >;
  onUpdateDownloaded?: (cb: () => void) => void;
  installUpdate?: () => void;
  getUpdateChannel?: () => Promise<'stable' | 'next' | null>;
  getPlatform?: () => string;
  setTitleBarTheme?: (background: string, foreground: string) => void;
  getWindowSettings?: () => Promise<DesktopWindowSettings>;
  setWindowSettings?: (patch: Partial<DesktopWindowSettings>) => Promise<DesktopWindowSettings>;
  setTrayState?: (state: DesktopTrayState) => void;
  onTrayAction?: (cb: (action: string) => void) => () => void;
  readClipboardFiles?: () => Promise<File[]>;
  saveFile?: (bytes: Uint8Array, name: string) => Promise<string | null>;
  copyImage?: (rgba: Uint8Array, width: number, height: number) => Promise<void>;
  revealFile?: (path: string) => Promise<void>;
  openLogFolder?: () => Promise<void>;
  writeLog?: (error: boolean, line: string) => Promise<void>;
}

interface DesktopTrayState {
  labels: {
    open: string;
    quit: string;
    mute: string;
    deafen: string;
    leaveCall: string;
    restartToUpdate: string;
  };
  call: { title: string; muted: boolean; deafened: boolean } | null;
  updateReady: boolean;
}

type SystemShortcuts = Record<string, string>;

interface DesktopWindowSettings {
  closeToTray: boolean;
  startMinimized: boolean;
  blockCapture: boolean;
  launchAtLogin: boolean;
}

interface Window {
  desktopAPI?: DesktopAPI;
}

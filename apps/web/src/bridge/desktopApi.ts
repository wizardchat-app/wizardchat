/** `window.desktopAPI` on Tauri: what the desktop app adds to the web UI */
import { getVersion } from '@tauri-apps/api/app';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { getCurrentWindow, UserAttentionType } from '@tauri-apps/api/window';
import {
  getDesktopSources,
  onOpenDesktopPicker,
  screenShareAudioSupported,
  selectDesktopSource,
  startScreenShare,
} from './screenCapture';

export function onDesktopEvent<T>(event: string, listener: (payload: T) => void): () => void {
  const unlisten = listen<T>(event, (e) => listener(e.payload));
  return () => void unlisten.then((stop) => stop());
}

function platform(): string {
  if (/Mac/.test(navigator.userAgent)) return 'darwin';
  if (/Win/.test(navigator.userAgent)) return 'win32';
  return 'linux';
}

async function pngOf(url: string, size = 256): Promise<string> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  canvas.getContext('2d')?.drawImage(image, 0, 0, size, size);
  return canvas.toDataURL('image/png').split(',')[1] ?? '';
}

interface ClipboardFile {
  name: string;
  mime: string;
  data: string;
}

async function readClipboardFiles(): Promise<File[]> {
  const files = await invoke<ClipboardFile[]>('clipboard_files');
  return files.map(({ name, mime, data }) => {
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new File([bytes], name, { type: mime });
  });
}

const takePendingRoom = () => invoke<string | null>('take_pending_room');

export const desktopApi: DesktopAPI = {
  showNotification: ({ title, body, icon, roomUrl }) =>
    invoke<boolean>('show_notification', { title, body, icon, roomUrl }),
  // A clicked notification leaves its room with the app until the UI takes it
  onOpenRoom(listener) {
    onDesktopEvent('open-room', () => {
      void takePendingRoom().then((url) => url && listener(url));
    });
  },
  getPendingRoom: takePendingRoom,
  setUnread(unread, iconUrl) {
    const apply = (icon?: string) => void invoke('set_unread', { unread, icon }).catch(() => {});
    if (platform() === 'darwin') {
      apply();
      return;
    }
    void pngOf(iconUrl).then(apply, () => apply());
  },
  requestAttention(on) {
    void getCurrentWindow()
      .requestUserAttention(on ? UserAttentionType.Critical : null)
      .catch(() => {});
  },
  getAppVersion: getVersion,
  getPlatform: platform,
  setTitleBarTheme(background) {
    void invoke('set_background_color', { color: background }).catch(() => {});
  },
  setGlobalKey: (id, code) => invoke('global_key_set', { id, code }),
  onGlobalKey: (listener) =>
    onDesktopEvent<{ id: string; down: boolean }>('global-key', ({ id, down }) =>
      listener(id, down)
    ),
  systemShortcuts: (codes) => invoke<SystemShortcuts | null>('system_shortcuts', { codes }),
  onSystemShortcuts: (listener) => onDesktopEvent<SystemShortcuts>('system-shortcuts', listener),
  setKeepAwake: (on) => invoke('keep_awake', { on }),
  watchSystemIdle: (afterMs) => invoke('watch_system_idle', { afterMs }),
  onSystemAway: (listener) => onDesktopEvent<boolean>('system-away', listener),
  getPushToTalkPermission: () => invoke<boolean>('global_keys_permission', { prompt: false }),
  openScreenCaptureSettings: () => invoke<void>('open_screen_capture_settings'),
  requestPushToTalkPermission: () => invoke<boolean>('global_keys_permission', { prompt: true }),
  onUpdateDownloaded(listener) {
    onDesktopEvent('update-downloaded', listener);
    void invoke<boolean>('update_ready').then((ready) => ready && listener());
  },
  installUpdate() {
    void invoke('install_update');
  },
  getUpdateChannel: () => invoke<'stable' | 'next' | null>('update_channel'),
  getWindowSettings: () => invoke<DesktopWindowSettings>('window_settings'),
  setWindowSettings: (patch) => invoke<DesktopWindowSettings>('set_window_settings', { patch }),
  setTrayState(state) {
    void invoke('set_tray_state', { state }).catch(() => {});
  },
  onTrayAction: (listener) => onDesktopEvent<string>('tray-action', listener),
  getDesktopSources,
  onOpenDesktopPicker,
  selectDesktopSource,
  screenShareAudioSupported,
  startScreenShare,
  readClipboardFiles: platform() === 'linux' ? readClipboardFiles : undefined,
  saveFile: (bytes, name) =>
    invoke<string | null>('save_media', bytes, {
      headers: { 'x-file-name': encodeURIComponent(name) },
    }),
  copyImage: (rgba, width, height) =>
    invoke('copy_image', rgba, {
      headers: { 'x-width': String(width), 'x-height': String(height) },
    }),
  revealFile: revealItemInDir,
  openLogFolder: () => invoke('open_log_dir'),
  writeLog: (error, line) => invoke('write_web_log', { error, line }),
};

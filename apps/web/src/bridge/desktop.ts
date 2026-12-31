/** What differs in the desktop app (Tauri): sign-in in the system browser, files, links */
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { openUrl } from '@tauri-apps/plugin-opener';
import i18n from '@/i18n';
import { PENDING_LINK_EVENT, STORAGE_KEY_PENDING_LINK } from '@/const/storageKeys';
import { matrixUriToMatrixTo, parseMatrixToUrl } from '@/util/matrixTo';
import { desktopApi, onDesktopEvent } from './desktopApi';

export const isDesktop = import.meta.env.DESKTOP;
const isMacDesktop = isDesktop && /Mac/.test(navigator.userAgent);
/** On Windows the window has no frame and the app draws minimize/maximize/close */
export const drawsWindowControls = isDesktop && /Windows/.test(navigator.userAgent);

/**
 * Runs a browser sign-in (OAuth or SSO): the server's page opens in the system browser and
 * redirects back to a local port.
 */
export interface SignInPage {
  reopen?: () => void;
  cancel?: () => void;
}

export async function signInInBrowser<T>(
  start: (redirectUri: string) => Promise<{ url(): string }>,
  finish: (callbackUrl: string) => Promise<T>,
  control: SignInPage = {}
): Promise<T> {
  const style = getComputedStyle(document.body);
  const background = [document.body, document.documentElement]
    .map((element) => getComputedStyle(element).backgroundColor)
    .find((color) => color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)');
  const page = {
    signedInTitle: i18n.t('auth.browserReturn.signedInTitle'),
    signedInBody: i18n.t('auth.browserReturn.signedInBody'),
    failedTitle: i18n.t('auth.browserReturn.failedTitle'),
    failedBody: i18n.t('auth.browserReturn.failedBody'),
    background: background ?? '',
    foreground: style.color,
  };
  const cancelled = new Promise<never>((_, reject) => {
    control.cancel = () => reject(Object.assign(new Error('cancelled'), { code: 'popupClosed' }));
  });
  cancelled.catch(() => {});
  const port = await invoke<number>('loopback_listen', { page });
  try {
    const pending = await Promise.race([start(`http://127.0.0.1:${port}/callback`), cancelled]);
    const url = pending.url();
    control.reopen = () => void openUrl(url);
    await openUrl(url);
    const callback = await Promise.race([invoke<string>('loopback_wait', { port }), cancelled]);
    return await finish(callback);
  } catch (error) {
    void invoke('loopback_cancel', { port });
    throw error;
  }
}

export function systemUses12Hour(): Promise<boolean | null> {
  return invoke<boolean | null>('system_uses_12_hour');
}

/** A URL the webview loads by byte range while the file downloads, so playback starts early */
export async function openMediaStream(
  client: { ready: Promise<number> },
  source: unknown,
  mimetype: string | null | undefined
): Promise<string> {
  const id = await invoke<string>('media_stream_open', {
    client: await client.ready,
    source,
    mimetype: mimetype ?? null,
  });
  return /Windows/.test(navigator.userAgent)
    ? `http://wzmedia.localhost/${id}`
    : `wzmedia://localhost/${id}`;
}

export function deleteDesktopStore(location: string): Promise<void> {
  return invoke('core_delete_store', { location });
}

export function isExternal(url: string): boolean {
  try {
    const { protocol } = new URL(url, location.href);
    return protocol === 'http:' || protocol === 'https:' || protocol === 'mailto:';
  } catch {
    return false;
  }
}

/** Opens an `org.wizardchat.desktop://` or `matrix:` link the app was opened with */
function openDeepLink() {
  void invoke<string | null>('take_deep_link').then((path) => {
    if (path?.startsWith('matrix:')) {
      const link = matrixUriToMatrixTo(path);
      if (!link) return;
      sessionStorage.setItem(STORAGE_KEY_PENDING_LINK, new URL(link).hash);
      dispatchEvent(new Event(PENDING_LINK_EVENT));
      return;
    }
    if (!path || path === location.pathname + location.search + location.hash) return;
    history.pushState(null, '', path);
    dispatchEvent(new PopStateEvent('popstate'));
  });
}

/** Installs the desktop API and window chrome; links that would open a new window go to the system browser */
export function installDesktopHooks(): void {
  if (!isDesktop) return;
  window.desktopAPI = desktopApi;
  onDesktopEvent('deep-link', openDeepLink);
  openDeepLink();
  // The window has no title bar of its own on macOS: the app's title bar sits under the
  // window buttons, which need room unless the window is fullscreen
  const root = document.documentElement;
  root.classList.add('desktop');
  if (isMacDesktop) root.classList.add('desktop-darwin');
  if (drawsWindowControls) root.classList.add('desktop-other');
  const appWindow = getCurrentWindow();
  const syncFullscreen = () =>
    appWindow
      .isFullscreen()
      .then((fullscreen) => root.classList.toggle('desktop-fullscreen', fullscreen));
  void syncFullscreen();
  void appWindow.onResized(syncFullscreen);

  const open = window.open.bind(window);
  window.open = (url, target, features) => {
    const href = url?.toString();
    if (href && isExternal(href) && new URL(href, location.href).origin !== location.origin) {
      void openUrl(href);
      return null;
    }
    return open(url, target, features);
  };
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Backspace' || event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    if (target?.isContentEditable || target?.closest?.('input, textarea, select')) return;
    event.preventDefault();
  });
  document.addEventListener(
    'click',
    (event) => {
      const link = (event.target as Element | null)?.closest?.('a[href]');
      if (!(link instanceof HTMLAnchorElement) || link.hasAttribute('download')) return;
      if (link.origin === location.origin || !isExternal(link.href)) return;
      const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
      if (event.button === 0 && !modified && parseMatrixToUrl(link.href)) return;
      event.preventDefault();
      void openUrl(link.href);
    },
    true
  );
}

function isMac(): boolean {
  if (typeof navigator === 'undefined') return false;
  const uaData = (navigator as Navigator & { userAgentData?: { platform: string } }).userAgentData;
  if (uaData?.platform) {
    return /mac/i.test(uaData.platform);
  }
  return /Mac/.test(navigator.userAgent);
}

export const IS_MAC = isMac();

export const MODIFIER_KEY = isMac() ? '⌘' : 'Ctrl';

export const ALT_KEY = isMac() ? '⌥' : 'Alt';

export const SHIFT_KEY = isMac() ? '⇧' : 'Shift';

export const MOD_MODIFIER = isMac() ? 'Meta' : 'Ctrl';

export const IS_WINDOWS_DESKTOP =
  '__TAURI_INTERNALS__' in window && /Win/.test(navigator.userAgent);

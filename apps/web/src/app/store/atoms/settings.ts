import { atom } from 'jotai';
import type { AvatarPlaceholder, RoleColors } from '@wizardchat/core';
import type { CustomTheme } from '@/theme/customTheme';
import { atomWithStorage } from 'jotai/utils';
import { MOD_MODIFIER } from '@/app/util/platform';
import { DEFAULT_SLOTS, resolveSlot, type ColorMode, type ThemeMode } from '@/theme/themeSlots';
import { themeEditorAtom } from './ui';
import {
  STORAGE_KEY_THEME_MODE,
  STORAGE_KEY_MESSAGE_LAYOUT,
  STORAGE_KEY_PREFERENCES,
  STORAGE_KEY_KEYBINDS,
  STORAGE_KEY_LANGUAGE,
  STORAGE_KEY_MIRROR_RTL,
  STORAGE_KEY_DEVELOPER_MODE,
  STORAGE_KEY_MIC_MUTED,
  STORAGE_KEY_DEAFENED,
} from '@/const/storageKeys';

export type MessageLayout = 'classic' | 'modern' | 'compact';
export type ThemeName =
  | 'Carbon'
  | 'Pewter'
  | 'Umbra'
  | 'Eclipse'
  | 'Parrot'
  | 'Hallow'
  | 'Garnet'
  | 'Ethereal'
  | 'Blossom'
  | 'Opaline'
  | 'Prism'
  | 'Cobalt'
  | 'Lapis'
  | 'Custom';
export type MediaVisibility = 'always' | 'private' | 'never';
export type LinkPreviews = 'off' | 'unencrypted' | 'all';
export type StreamerMode = 'always' | 'screenshare' | 'off';
export type ReducedMotion = 'system' | 'on' | 'off';
export type ChatDensity = 'compact' | 'default' | 'spacious';
export type TimeFormat = 'auto' | '12h' | '24h';
export type { ColorMode, ThemeMode } from '@/theme/themeSlots';

export interface Keybinds {
  toggleMute: string;
  toggleDeafen: string;
  toggleScreenShare?: string;
  toggleCamera?: string;
  pushToTalk: string;
}

export const DEFAULT_KEYBINDS: Keybinds = {
  toggleMute: `${MOD_MODIFIER}+Shift+KeyM`,
  toggleDeafen: `${MOD_MODIFIER}+Shift+KeyD`,
  toggleScreenShare: `${MOD_MODIFIER}+Shift+KeyE`,
  toggleCamera: `${MOD_MODIFIER}+Shift+KeyO`,
  pushToTalk: '',
};

export interface Preferences {
  typingIndicators: boolean;
  notificationSounds: boolean;
  notificationBanners: boolean;
  sendReadReceipts: boolean;
  prettifyLinks: boolean;
  linkPreviews: LinkPreviews;
  markdown: boolean;
  showRoomAvatars: boolean;
  showSpaceAvatars: boolean;
  showLastMessage: boolean;
  mergeHomeAndDms: boolean;
  sortRoomsByActivity: boolean;
  keepSectionsByActivity: boolean;
  showPresenceDots: boolean;
  showCallUsers: boolean;
  roomListTree: boolean;
  roleColors: RoleColors;
  avatarPlaceholder: AvatarPlaceholder;
  groupImages: boolean;
  stripPhotoMetadata: boolean;
  compressImages: boolean;
  sendAsGallery: boolean;
  largeEmoji: boolean;
  emoticonsToEmoji: boolean;
  alwaysShowTime: boolean;
  showJoinLeave: boolean;
  showProfileChanges: boolean;
  customThemes: CustomTheme[];
  lightTheme: string;
  darkTheme: string;
  autoplayGifs: boolean;
  mediaVisibility: MediaVisibility;
  streamerMode: StreamerMode;
  reducedMotion: ReducedMotion;
  chatFontSize: number;
  chatDensity: ChatDensity;
  timeFormat: TimeFormat;
  alignOwnRight: boolean;
  uiZoom: number;
  reducedMotionApplied: boolean | null;
  themedAppIcon: boolean;
  excludeInsecureSessions: boolean;
  pushToTalk: boolean;
  voiceSounds: Partial<Record<string, boolean>>;
  soundboardVolume: number;
}

export const themeModeAtom = atomWithStorage<ThemeMode>(
  STORAGE_KEY_THEME_MODE,
  'system',
  undefined,
  {
    getOnInit: true,
  }
);

const darkQuery = () =>
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

export const systemColorModeAtom = atom<ColorMode>(
  darkQuery()?.matches === false ? 'light' : 'dark'
);
systemColorModeAtom.onMount = (set) => {
  const query = darkQuery();
  if (!query) return;
  const update = () => set(query.matches ? 'dark' : 'light');
  update();
  query.addEventListener('change', update);
  return () => query.removeEventListener('change', update);
};

export const colorModeAtom = atom<ColorMode>((get) => {
  const mode = get(themeModeAtom);
  return mode === 'system' ? get(systemColorModeAtom) : mode;
});

export const messageLayoutAtom = atomWithStorage<MessageLayout>(
  STORAGE_KEY_MESSAGE_LAYOUT,
  'modern'
);

export const keybindsAtom = atomWithStorage<Keybinds>(STORAGE_KEY_KEYBINDS, DEFAULT_KEYBINDS);

export const DEFAULT_PREFERENCES: Preferences = {
  typingIndicators: true,
  notificationSounds: true,
  notificationBanners: import.meta.env.DESKTOP,
  sendReadReceipts: true,
  prettifyLinks: false,
  linkPreviews: 'unencrypted',
  markdown: true,
  showRoomAvatars: true,
  showSpaceAvatars: false,
  showLastMessage: false,
  mergeHomeAndDms: false,
  sortRoomsByActivity: false,
  keepSectionsByActivity: false,
  showPresenceDots: true,
  showCallUsers: false,
  roomListTree: false,
  roleColors: 'names',
  avatarPlaceholder: 'hat',
  groupImages: true,
  stripPhotoMetadata: true,
  compressImages: false,
  sendAsGallery: false,
  largeEmoji: true,
  emoticonsToEmoji: false,
  alwaysShowTime: false,
  showJoinLeave: true,
  showProfileChanges: false,
  customThemes: [],
  lightTheme: DEFAULT_SLOTS.light,
  darkTheme: DEFAULT_SLOTS.dark,
  autoplayGifs: true,
  mediaVisibility: 'always',
  streamerMode: 'screenshare',
  reducedMotion: 'system',
  chatFontSize: 15,
  chatDensity: 'default',
  timeFormat: 'auto',
  alignOwnRight: false,
  uiZoom: 100,
  reducedMotionApplied: null,
  themedAppIcon: false,
  excludeInsecureSessions: false,
  pushToTalk: false,
  voiceSounds: {},
  soundboardVolume: 0.5,
};

export const preferencesAtom = atomWithStorage<Preferences>(
  STORAGE_KEY_PREFERENCES,
  DEFAULT_PREFERENCES
);

function preferenceFieldAtom<K extends keyof Preferences>(key: K) {
  return atom(
    (get) => get(preferencesAtom)[key] ?? DEFAULT_PREFERENCES[key],
    (_get, set, value: Preferences[K]) =>
      set(preferencesAtom, (prev) => ({ ...prev, [key]: value }))
  );
}

export const typingIndicatorsAtom = preferenceFieldAtom('typingIndicators');
export const notificationSoundsAtom = preferenceFieldAtom('notificationSounds');
export const notificationBannersAtom = preferenceFieldAtom('notificationBanners');
export const sendReadReceiptsAtom = preferenceFieldAtom('sendReadReceipts');
export const prettifyLinksAtom = preferenceFieldAtom('prettifyLinks');
export const linkPreviewsAtom = preferenceFieldAtom('linkPreviews');
export const markdownAtom = preferenceFieldAtom('markdown');
export const showRoomAvatarsAtom = preferenceFieldAtom('showRoomAvatars');
export const showSpaceAvatarsAtom = preferenceFieldAtom('showSpaceAvatars');
export const showLastMessageAtom = preferenceFieldAtom('showLastMessage');
export const mergeHomeAndDmsAtom = preferenceFieldAtom('mergeHomeAndDms');
export const sortRoomsByActivityAtom = preferenceFieldAtom('sortRoomsByActivity');
export const keepSectionsByActivityAtom = preferenceFieldAtom('keepSectionsByActivity');
export const showPresenceDotsAtom = preferenceFieldAtom('showPresenceDots');
export const showCallUsersAtom = preferenceFieldAtom('showCallUsers');
export const roomListTreeAtom = preferenceFieldAtom('roomListTree');
export const roleColorsAtom = preferenceFieldAtom('roleColors');
export const avatarPlaceholderAtom = preferenceFieldAtom('avatarPlaceholder');
export const groupImagesAtom = preferenceFieldAtom('groupImages');
export const stripPhotoMetadataAtom = preferenceFieldAtom('stripPhotoMetadata');
export const compressImagesAtom = preferenceFieldAtom('compressImages');
export const sendAsGalleryAtom = preferenceFieldAtom('sendAsGallery');
export const largeEmojiAtom = preferenceFieldAtom('largeEmoji');
export const emoticonsToEmojiAtom = preferenceFieldAtom('emoticonsToEmoji');
export const alwaysShowTimeAtom = preferenceFieldAtom('alwaysShowTime');
export const showJoinLeaveAtom = preferenceFieldAtom('showJoinLeave');
export const showProfileChangesAtom = preferenceFieldAtom('showProfileChanges');
export const customThemesAtom = preferenceFieldAtom('customThemes');
export const lightThemeAtom = preferenceFieldAtom('lightTheme');
export const darkThemeAtom = preferenceFieldAtom('darkTheme');
export const themeSlotAtom = (mode: ColorMode) =>
  mode === 'light' ? lightThemeAtom : darkThemeAtom;

const activeThemeAtom = atom((get) => {
  const themes = get(customThemesAtom);
  const editing = themes.find((t) => t.id === get(themeEditorAtom));
  if (editing) return editing;
  const mode = get(colorModeAtom);
  return resolveSlot(get(themeSlotAtom(mode)), mode, themes);
});
export const themeAtom = atom<ThemeName>((get) => {
  const active = get(activeThemeAtom);
  return typeof active === 'string' ? active : 'Custom';
});
export const activeCustomThemeAtom = atom((get) => {
  const active = get(activeThemeAtom);
  return typeof active === 'string' ? null : active;
});
export const autoplayGifsAtom = preferenceFieldAtom('autoplayGifs');
export const mediaVisibilityAtom = preferenceFieldAtom('mediaVisibility');
export const streamerModeAtom = preferenceFieldAtom('streamerMode');
export const reducedMotionAtom = preferenceFieldAtom('reducedMotion');
export const chatFontSizeAtom = preferenceFieldAtom('chatFontSize');
export const chatDensityAtom = preferenceFieldAtom('chatDensity');
export const timeFormatAtom = preferenceFieldAtom('timeFormat');
export const alignOwnRightAtom = preferenceFieldAtom('alignOwnRight');
export const uiZoomAtom = preferenceFieldAtom('uiZoom');
export const themedAppIconAtom = preferenceFieldAtom('themedAppIcon');
export const excludeInsecureSessionsAtom = preferenceFieldAtom('excludeInsecureSessions');
export const pushToTalkEnabledAtom = preferenceFieldAtom('pushToTalk');
export const voiceSoundsAtom = preferenceFieldAtom('voiceSounds');
export const soundboardVolumeAtom = preferenceFieldAtom('soundboardVolume');

const rawStringStorage = {
  getItem: (key: string, init: string) => localStorage.getItem(key) ?? init,
  setItem: (key: string, value: string) => localStorage.setItem(key, value),
  removeItem: (key: string) => localStorage.removeItem(key),
};

export const mirrorRtlAtom = atomWithStorage<boolean>(STORAGE_KEY_MIRROR_RTL, true);
export const languageAtom = atomWithStorage<string>(STORAGE_KEY_LANGUAGE, 'en', rawStringStorage);

export const developerModeAtom = atomWithStorage<boolean>(STORAGE_KEY_DEVELOPER_MODE, false);

export const micMutedAtom = atomWithStorage<boolean>(STORAGE_KEY_MIC_MUTED, false);

export const deafenedAtom = atomWithStorage<boolean>(STORAGE_KEY_DEAFENED, false);

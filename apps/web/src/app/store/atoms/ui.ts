import { atom, type Getter, type Setter } from 'jotai';
import { atomWithStorage } from 'jotai/utils';
import { roomsByIdAtom } from '@/app/data/atoms';
import type { VerificationEmoji, VerificationFlow, WizardClient } from '@wizardchat/core';
import {
  STORAGE_KEY_SIDEBAR_VIEW,
  STORAGE_KEY_CLOSED_NAV_CATEGORIES,
  STORAGE_KEY_SPACE_OVERVIEW_VIEW,
  STORAGE_KEY_SPACE_TREE_OPEN,
  STORAGE_KEY_THREAD_LAST_SEEN,
  STORAGE_KEY_THREAD_VIEW,
  STORAGE_KEY_THREAD_PANEL_WIDTH,
  STORAGE_KEY_ROOM_LIST_WIDTH,
  STORAGE_KEY_MEMBERS_PANEL_WIDTH,
  STORAGE_KEY_WIDGETS_PANEL_WIDTH,
  STORAGE_KEY_HIDDEN_MEDIA,
  STORAGE_KEY_EMOJI_FREQUENCY,
  STORAGE_KEY_RECENT_INVITES,
  STORAGE_KEY_MEMBERS_PANEL,
  STORAGE_KEY_ACTIVE_NOW_OPEN,
  STORAGE_KEY_VERIFY_SKIPPED_DEVICE,
  STORAGE_KEY_WHATS_NEW_SEEN,
} from '@/const/storageKeys';
import {
  THREAD_PANEL_WIDTH_MIN,
  THREAD_PANEL_WIDTH_MAX,
  THREAD_PANEL_WIDTH_DEFAULT,
  ROOM_LIST_WIDTH_MIN,
  ROOM_LIST_WIDTH_MAX,
  ROOM_LIST_WIDTH_DEFAULT,
  MEMBERS_PANEL_WIDTH_MIN,
  MEMBERS_PANEL_WIDTH_MAX,
  MEMBERS_PANEL_WIDTH_DEFAULT,
  WIDGETS_PANEL_WIDTH_MIN,
  WIDGETS_PANEL_WIDTH_MAX,
  WIDGETS_PANEL_WIDTH_DEFAULT,
} from '@/const/panelWidths';
import { atomWithAccountStorage } from './accountStorage';
import type { CustomEditor } from '@/app/features/timeline/composer/editor/types';

export {
  THREAD_PANEL_WIDTH_MIN,
  THREAD_PANEL_WIDTH_MAX,
  THREAD_PANEL_WIDTH_DEFAULT,
  ROOM_LIST_WIDTH_MIN,
  ROOM_LIST_WIDTH_MAX,
  ROOM_LIST_WIDTH_DEFAULT,
  MEMBERS_PANEL_WIDTH_MIN,
  MEMBERS_PANEL_WIDTH_MAX,
  MEMBERS_PANEL_WIDTH_DEFAULT,
  WIDGETS_PANEL_WIDTH_MIN,
  WIDGETS_PANEL_WIDTH_MAX,
  WIDGETS_PANEL_WIDTH_DEFAULT,
};

export type { SyncState } from '@wizardchat/core';
export { syncStateAtom } from '@/app/data/atoms';

export const connectionLostAtom = atom(false);

// Toast notifications
export interface Toast {
  id: string;
  message: string;
  type: 'info' | 'success' | 'error' | 'warning';
  duration?: number;
  onClick?: () => void;
  actionLabel?: string;
}
export const toastsAtom = atom<Toast[]>([]);

// Confirm modal
export interface ConfirmState {
  open: boolean;
  title: string;
  message: string;
  danger?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
  cancelPrimary?: boolean;
  alert?: boolean;
  resolve?: (confirmed: boolean) => void;
}
export const confirmModalAtom = atom<ConfirmState>({
  open: false,
  title: '',
  message: '',
});

// Prompt modal
export interface PromptState {
  open: boolean;
  title: string;
  message: string;
  defaultValue?: string;
  resolve?: (value: string | null) => void;
}
export const promptModalAtom = atom<PromptState>({
  open: false,
  title: '',
  message: '',
});

// Active modals
export const settingsOpenAtom = atom(false);
export const themeEditorAtom = atom<string | null>(null);

export interface CreateRoomState {
  open: boolean;
  spaceId?: string | null;
  spaceName?: string | null;
  sectionTag?: string | null;
}
export const createRoomOpenAtom = atom<CreateRoomState>({ open: false });
export const newDmOpenAtom = atom(false);
export interface CreateSpaceState {
  open: boolean;
  parentSpaceId?: string | null;
  parentSpaceName?: string | null;
  view?: 'join';
}
export const createSpaceOpenAtom = atom<CreateSpaceState>({ open: false });
export interface InviteModalState {
  roomId: string;
  name: string;
  isSpace: boolean;
}
export const inviteModalRoomIdAtom = atom<InviteModalState | null>(null);
export const roomSettingsRoomIdAtom = atom<string | null>(null);
export const roomSettingsTabAtom = atom<
  'general' | 'members' | 'permissions' | 'widgets' | 'emojis' | 'sounds' | 'developer' | null
>(null);
export const spaceSettingsRoomIdAtom = atom<string | null>(null);
export const spaceSettingsHighlightAtom = atom<string | null>(null);

export interface AddRoomToSpaceState {
  open: boolean;
  spaceId: string;
  spaceName: string;
  type?: 'room' | 'subspace';
}
export const addRoomToSpaceAtom = atom<AddRoomToSpaceState | null>(null);

export interface ForwardMessageState {
  open: boolean;
  roomId: string;
  eventId: string;
  preview: string;
}
export const forwardMessageAtom = atom<ForwardMessageState | null>(null);

export interface VerificationBannerState {
  visible: boolean;
  text: string;
  request?: VerificationFlow;
}
export const verificationBannerAtom = atom<VerificationBannerState>({
  visible: false,
  text: '',
});

// Recovery key display modal (shown after generating a new key)
export interface RecoveryKeyModalState {
  open: boolean;
  recoveryKey: string;
  isRegenerating?: boolean;
}
export const recoveryKeyModalAtom = atom<RecoveryKeyModalState>({
  open: false,
  recoveryKey: '',
});

// Enter recovery key modal (for restoring from backup)
export interface EnterRecoveryKeyModalState {
  open: boolean;
  resolve?: (key: string | null) => void;
}
export const enterRecoveryKeyModalAtom = atom<EnterRecoveryKeyModalState>({
  open: false,
});

// Cross-signing UIA modal - shown when uploading cross-signing keys requires re-auth
export interface CrossSigningUiaState {
  open: boolean;
  offerSso: boolean;
  error?: string;
  resetUrl?: string;
  resolve?: (
    result: { type: 'password'; password: string } | { type: 'sso' } | { type: 'reset' } | null
  ) => void;
}
export const crossSigningUiaAtom = atom<CrossSigningUiaState>({ open: false, offerSso: false });

export const globalSearchOpenAtom = atom(false);

export interface RoomMessageMatch {
  eventId: string;
  senderName: string;
  senderAvatar: string | null;
  senderColorId: string;
  personaAccountName: string | null;
  body: string;
  ts: number;
}

export interface RoomMessageSearcher {
  roomId: string;
  find: (query: string, limit: number) => { matches: RoomMessageMatch[]; total: number };
  jumpTo: (eventId: string) => void;
}
export const roomMessageSearcherAtom = atom<RoomMessageSearcher | null>(null);

export interface RoomSearchRequest {
  roomId: string;
  query: string;
  openedAt: number;
}
export const roomSearchAtom = atom<RoomSearchRequest | null>(null);

export interface RoomSearchResults {
  roomId: string;
  matchCount: number;
  activeMatch: number;
  next: () => void;
  prev: () => void;
}
export const roomSearchResultsAtom = atom<RoomSearchResults | null>(null);
export const exploreOpenAtom = atom(false);

export const getAppsOpenAtom = atom(false);
export const inboxOpenAtom = atom(false);

export interface ComposerAttachment {
  id: string;
  file: File;
  previewUrl: string;
  oversized: boolean;
  caption: string;
  spoiler: boolean;
}
export const composerAttachmentsAtom = atom<Record<string, ComposerAttachment[]>>({});

export function composerDraftKey(roomId: string, threadId?: string | null): string {
  return threadId ? `${roomId}|${threadId}` : roomId;
}

export const composerFocusRequestAtom = atom<{ key: string; at: number } | null>(null);

export interface ReportMessageState {
  open: boolean;
  kind?: 'message' | 'room' | 'user';
  roomId: string;
  eventId: string;
  senderId: string;
  resolve?: (reason: string | null) => void;
}
export const reportMessageAtom = atom<ReportMessageState>({
  open: false,
  roomId: '',
  eventId: '',
  senderId: '',
});

export type SessionVerificationStatus = 'checking' | 'verified' | 'unverified' | 'no-identity';
export interface SessionVerificationState {
  status: SessionVerificationStatus;
  hasOtherVerifiedSession: boolean;
  hasRecoveryKey: boolean;
}
export const sessionVerificationAtom = atom<SessionVerificationState>({
  status: 'checking',
  hasOtherVerifiedSession: false,
  hasRecoveryKey: false,
});

export const verifySkippedDeviceAtom = atomWithAccountStorage<string | null>(
  STORAGE_KEY_VERIFY_SKIPPED_DEVICE,
  null
);

// Target page to open in Settings (set externally before settingsOpenAtom)
export type SettingsPage =
  | 'profile'
  | 'account'
  | 'appearance'
  | 'accessibility'
  | 'privacy'
  | 'notifications'
  | 'voice-video'
  | 'emojis-stickers'
  | 'personas'
  | 'soundboard'
  | 'keybinds'
  | 'language'
  | 'desktop'
  | 'developer'
  | 'sessions'
  | 'encryption'
  | 'about';
export const settingsPageAtom = atom<SettingsPage | null>(null);
export const settingsHighlightAtom = atom<string | null>(null);

export interface EmojiVerificationState {
  open: boolean;
  request?: VerificationFlow;
  emojis?: VerificationEmoji[];
  otherUserId?: string;
  phase: 'waiting' | 'comparing' | 'done' | 'cancelled';
}
export const emojiVerificationAtom = atom<EmojiVerificationState>({
  open: false,
  phase: 'waiting',
});

export type SidebarView = 'home' | 'dms' | 'space';
export const sidebarViewAtom = atomWithStorage<SidebarView>(STORAGE_KEY_SIDEBAR_VIEW, 'home');

export interface EditMessageState {
  roomId: string;
  eventId: string;
  body: string;
  msgtype: string;
  threadId?: string | null;
}
export const editMessageAtom = atom<EditMessageState | null>(null);

export const editComposerEmojiInserterAtom = atom<{
  (emoji: string, mxcUrl?: string): void;
} | null>(null);

export const editComposerEditorAtom = atom<CustomEditor | null>(null);

export type ChatPane = 'main' | 'thread';
const activeChatPanesAtom = atom<Record<string, ChatPane>>({});
export const activeChatPaneAtom = atom(
  (get) => get(activeChatPanesAtom),
  (get, set, { roomId, pane }: { roomId: string; pane: ChatPane }) => {
    if (get(activeChatPanesAtom)[roomId] === pane) return;
    set(activeChatPanesAtom, { ...get(activeChatPanesAtom), [roomId]: pane });
  }
);

export interface EmojiPickerState {
  anchor: HTMLElement | null;
  anchorRect?: { x: number; y: number; width: number; height: number } | null;
  onPick: (emoji: string, mxcUrl?: string) => void;
  client: WizardClient;
  roomId: string;
  unicodeOnly?: boolean;
  placement?: 'bottom-start' | 'left-start' | 'right-start';
}
export const emojiPickerAtom = atom<EmojiPickerState | null>(null);

export type ThreadsPanelView = { type: 'list' } | { type: 'thread'; rootEventId: string };

type BasePanel =
  | { kind: 'none' }
  | { kind: 'members' }
  | { kind: 'spaceMembers' }
  | { kind: 'widgets' }
  | { kind: 'media' };

type SidePanel =
  BasePanel | { kind: 'threads'; view: ThreadsPanelView } | { kind: 'roomChat'; roomId: string };

type SidePanelContext = 'room' | 'voice';
const sidePanelContextAtom = atom<SidePanelContext>('room');
const panelRoomIdAtom = atom<string | null>(null);

const basePanelsAtom = atom<Record<SidePanelContext, BasePanel>>({
  room: { kind: 'members' },
  voice: { kind: 'none' },
});
const roomThreadsAtom = atom<Record<string, ThreadsPanelView>>({});
const roomChatsAtom = atom<Record<SidePanelContext, string | null>>({ room: null, voice: null });

const sidePanelAtom = atom<SidePanel>((get) => {
  const context = get(sidePanelContextAtom);
  const chatRoomId = get(roomChatsAtom)[context];
  if (chatRoomId) return { kind: 'roomChat', roomId: chatRoomId };
  const roomId = get(panelRoomIdAtom);
  const view = roomId !== null ? get(roomThreadsAtom)[roomId] : undefined;
  if (view) return { kind: 'threads', view };
  return get(basePanelsAtom)[context];
});

export const roomChatRoomIdAtom = atom((get) => {
  const panel = get(sidePanelAtom);
  return panel.kind === 'roomChat' ? panel.roomId : null;
});

export const roomChatPanelOpenAtom = atom((get) => get(roomChatRoomIdAtom) !== null);

type BoolUpdater = boolean | ((prev: boolean) => boolean);
type ThreadsUpdater =
  ThreadsPanelView | null | ((prev: ThreadsPanelView | null) => ThreadsPanelView | null);

function resolveBool(updater: BoolUpdater, current: boolean): boolean {
  return typeof updater === 'function' ? updater(current) : updater;
}

function resolveThreads(updater: ThreadsUpdater, current: ThreadsPanelView | null) {
  return typeof updater === 'function' ? updater(current) : updater;
}

function setRoomThreads(get: Getter, set: Setter, view: ThreadsPanelView | null) {
  const roomId = get(panelRoomIdAtom);
  if (roomId === null) return;
  const threads = { ...get(roomThreadsAtom) };
  if (view) threads[roomId] = view;
  else delete threads[roomId];
  set(roomThreadsAtom, threads);
}

function setRoomChat(get: Getter, set: Setter, roomId: string | null) {
  const context = get(sidePanelContextAtom);
  set(roomChatsAtom, { ...get(roomChatsAtom), [context]: roomId });
}

function closeMediaPanel(get: Getter, set: Setter) {
  const context = get(sidePanelContextAtom);
  const bases = get(basePanelsAtom);
  if (bases[context].kind === 'media') {
    set(basePanelsAtom, { ...bases, [context]: { kind: 'none' } });
  }
}

function basePanelAtom(kind: 'members' | 'spaceMembers' | 'widgets' | 'media') {
  return atom<boolean, [BoolUpdater], void>(
    (get) => get(sidePanelAtom).kind === kind,
    (get, set, updater) => {
      const open = resolveBool(updater, get(sidePanelAtom).kind === kind);
      const context = get(sidePanelContextAtom);
      const bases = get(basePanelsAtom);
      if (open) {
        setRoomChat(get, set, null);
        setRoomThreads(get, set, null);
        set(basePanelsAtom, { ...bases, [context]: { kind } });
      } else if (bases[context].kind === kind) {
        set(basePanelsAtom, { ...bases, [context]: { kind: 'none' } });
      }
    }
  );
}

export const membersPanelOpenAtom = basePanelAtom('members');
export const spaceMembersPanelOpenAtom = basePanelAtom('spaceMembers');
export const widgetsPanelOpenAtom = basePanelAtom('widgets');
export const mediaPanelOpenAtom = basePanelAtom('media');

export const threadsPanelViewAtom = atom<ThreadsPanelView | null, [ThreadsUpdater], void>(
  (get) => {
    const panel = get(sidePanelAtom);
    return panel.kind === 'threads' ? panel.view : null;
  },
  (get, set, updater) => {
    const panel = get(sidePanelAtom);
    const view = resolveThreads(updater, panel.kind === 'threads' ? panel.view : null);
    if (view) {
      setRoomChat(get, set, null);
      closeMediaPanel(get, set);
    }
    const roomId = get(panelRoomIdAtom);
    if (view?.type === 'thread' && roomId) set(activeChatPaneAtom, { roomId, pane: 'thread' });
    setRoomThreads(get, set, view);
  }
);

export const threadFilterAtom = atom<'all' | 'my'>('all');

export const threadSearchAtom = atom<{ roomId: string; query: string } | null>(null);

export const threadSortAtom = atom<'activity' | 'newest'>('activity');

export const threadViewAtom = atomWithStorage<'list' | 'grid'>(STORAGE_KEY_THREAD_VIEW, 'list');

export const openRoomChatAtom = atom(null, (get, set, roomId: string) => {
  setRoomChat(get, set, roomId);
});

export const closeRoomChatAtom = atom(null, (get, set) => {
  setRoomChat(get, set, null);
});

export const enterRoomSidePanelAtom = atom(
  null,
  (get, set, { context, roomId }: { context: SidePanelContext; roomId: string | null }) => {
    const chats = get(roomChatsAtom);
    // a voice room chat opened from a chat room stays open when you enter that voice room
    if (context === 'voice' && roomId !== null && chats.room === roomId) {
      set(roomChatsAtom, { room: null, voice: roomId });
    }
    set(sidePanelContextAtom, context);
    set(panelRoomIdAtom, roomId);
  }
);

const openPostsAtom = atom<Record<string, string | null>>({});

/** The post shown in each forum room; none while it shows the list */
export const openPostAtom = atom(
  (get) => get(openPostsAtom),
  (get, set, { roomId, rootEventId }: { roomId: string; rootEventId: string | null }) => {
    set(openPostsAtom, { ...get(openPostsAtom), [roomId]: rootEventId });
    if (rootEventId) set(activeChatPaneAtom, { roomId, pane: 'thread' });
  }
);

export const openRoomThreadAtom = atom(
  null,
  (get, set, { roomId, rootEventId }: { roomId: string; rootEventId: string }) => {
    if (get(roomsByIdAtom).get(roomId)?.isForum) {
      set(openPostAtom, { roomId, rootEventId });
      return;
    }
    set(roomThreadsAtom, { ...get(roomThreadsAtom), [roomId]: { type: 'thread', rootEventId } });
    set(activeChatPaneAtom, { roomId, pane: 'thread' });
    if (get(panelRoomIdAtom) === roomId) {
      setRoomChat(get, set, null);
      closeMediaPanel(get, set);
    }
  }
);

export const threadPanelExpandedAtom = atom(false);

export const activeNowOpenAtom = atomWithStorage(STORAGE_KEY_ACTIVE_NOW_OPEN, true, undefined, {
  getOnInit: true,
});

function panelWidthAtom(key: string, min: number, max: number, fallback: number) {
  const clamp = (width: number) =>
    Number.isFinite(width) ? Math.min(max, Math.max(min, width)) : fallback;
  const stored = atomWithStorage<number>(key, fallback);
  return atom(
    (get) => clamp(get(stored)),
    (_get, set, width: number) => set(stored, clamp(width))
  );
}

export const threadPanelWidthAtom = panelWidthAtom(
  STORAGE_KEY_THREAD_PANEL_WIDTH,
  THREAD_PANEL_WIDTH_MIN,
  THREAD_PANEL_WIDTH_MAX,
  THREAD_PANEL_WIDTH_DEFAULT
);

export const roomListWidthAtom = panelWidthAtom(
  STORAGE_KEY_ROOM_LIST_WIDTH,
  ROOM_LIST_WIDTH_MIN,
  ROOM_LIST_WIDTH_MAX,
  ROOM_LIST_WIDTH_DEFAULT
);

export const membersPanelWidthAtom = panelWidthAtom(
  STORAGE_KEY_MEMBERS_PANEL_WIDTH,
  MEMBERS_PANEL_WIDTH_MIN,
  MEMBERS_PANEL_WIDTH_MAX,
  MEMBERS_PANEL_WIDTH_DEFAULT
);

export const widgetsPanelWidthAtom = panelWidthAtom(
  STORAGE_KEY_WIDGETS_PANEL_WIDTH,
  WIDGETS_PANEL_WIDTH_MIN,
  WIDGETS_PANEL_WIDTH_MAX,
  WIDGETS_PANEL_WIDTH_DEFAULT
);

// Maps thread root event ID -> last-seen renderable reply event ID.
// Persisted to localStorage so the unread dot stays cleared across hot reloads and page refreshes.
export const threadLastSeenAtom = atomWithAccountStorage<Record<string, string>>(
  STORAGE_KEY_THREAD_LAST_SEEN,
  {}
);

// Maps media event ID -> hidden by the local user (per-message "hide media").
// Persisted so a hidden message stays hidden across reloads.
export const hiddenMediaAtom = atomWithAccountStorage<Record<string, boolean>>(
  STORAGE_KEY_HIDDEN_MEDIA,
  {}
);

export const updateAvailableAtom = atom(false);

export interface RoomScrollState {
  atBottom: boolean;
  scrollTop?: number;
}

export const closedNavCategoriesAtom = atomWithAccountStorage<string[]>(
  STORAGE_KEY_CLOSED_NAV_CATEGORIES,
  []
);

export type SpaceOverviewView = 'list' | 'tree';

export const spaceOverviewViewAtom = atomWithAccountStorage<SpaceOverviewView>(
  STORAGE_KEY_SPACE_OVERVIEW_VIEW,
  'list'
);

// Spaces the user opened or closed, by their path in the tree; the rest open on the first level only
export const spaceTreeOpenAtom = atomWithAccountStorage<Record<string, boolean>>(
  STORAGE_KEY_SPACE_TREE_OPEN,
  {}
);

export const emojiFrequencyAtom = atomWithAccountStorage<Record<string, number>>(
  STORAGE_KEY_EMOJI_FREQUENCY,
  {}
);

interface RecentUser {
  userId: string;
  displayName: string;
  avatarMxc: string | null;
  timestamp: number;
}

export const recentInvitesAtom = atomWithAccountStorage<RecentUser[]>(
  STORAGE_KEY_RECENT_INVITES,
  []
);

export const membersPanelStateAtom = atomWithStorage<{
  sort: 'az' | 'za';
}>(STORAGE_KEY_MEMBERS_PANEL, { sort: 'az' });

export const optimisticRedactedIdsAtom = atom<ReadonlySet<string>>(new Set<string>());

export const optimisticEditBodiesAtom = atom<ReadonlyMap<string, string>>(
  new Map<string, string>()
);

export const whatsNewOpenAtom = atom(false);

export const whatsNewSeenAtom = atomWithAccountStorage<string | null>(
  STORAGE_KEY_WHATS_NEW_SEEN,
  null
);

export const pendingEventJumpAtom = atom<{ roomId: string; eventId: string } | null>(null);

export type ImageCropShape = 'circle' | 'rounded';
export interface ImageCropState {
  open: boolean;
  src?: string;
  shape?: ImageCropShape;
  type?: string;
  resolve?: (blob: Blob | null) => void;
}
export const imageCropAtom = atom<ImageCropState>({ open: false });

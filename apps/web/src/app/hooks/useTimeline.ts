import { useAtomValue } from 'jotai';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  developerModeAtom,
  groupImagesAtom,
  showJoinLeaveAtom,
  showProfileChangesAtom,
} from '@/app/store/atoms/settings';
import { useTranslation } from 'react-i18next';
import type {
  RoomTimeline,
  ImageGroup,
  TimelineDisplay,
  TimelineEntry,
  TimelineKind,
  UnreadStart,
  WizardClient,
} from '@wizardchat/core';
import {
  useMembers,
  useRoomDetails,
  useRoomSettings,
  useTimeline as useCoreTimeline,
} from '@/app/data';
import { useIgnoredUsers } from '@/app/hooks/useIgnoredUsers';
import { formatUserId } from '@/util/matrix';
import { formatDateLabel } from '@/util/format';
import { isPinnedEvent } from '@/app/features/timeline/message/pinning';
import {
  computeRoomPermissions,
  computeMessagePermissions,
  type RoomPermissions,
} from '@/app/features/timeline/message/permissions';
import {
  entryEventId,
  isEventEntry,
  personaAvatar,
  type EventEntry,
} from '@/app/features/timeline/message/entry';
import type { ItemRange } from '@/app/hooks/useVirtualPaginator';

export type { EventEntry };

const PAGINATION_LIMIT = 80;
const PAGE_EVENTS = 30;
const PAGINATION_TIMEOUT_MS = 25000;

const NOT_CONTENT = new Set(['membership', 'profileChange', 'state', 'call', 'callPart', 'other']);

const EMPTY_REDACTED = new Set<string>();
const EMPTY_EDITS = new Map<string, string>();
const EMPTY_GROUPS = new Set<string>();
const MAIN_KIND: TimelineKind = { type: 'unread' };
const LIVE_KIND: TimelineKind = { type: 'main' };

/** Read avatars sit on messages only, not on joins, leaves or call events */
export function isReceiptAnchorEntry(entry: TimelineEntry): entry is EventEntry {
  return entry.kind === 'event' && !NOT_CONTENT.has(entry.content.type);
}

export function dayStartsOf(entries: readonly TimelineEntry[]): ReadonlySet<string> {
  const starts = new Set<string>();
  let afterDivider = false;
  for (const entry of entries) {
    if (entry.kind === 'dateDivider') afterDivider = true;
    else if (entry.kind === 'event') {
      if (afterDivider) starts.add(entry.id);
      afterDivider = false;
    }
  }
  return starts;
}

export interface TimelineItem {
  event: EventEntry;
  eventId: string;
  isOwn: boolean;
  senderId: string;
  senderName: string;
  senderAvatar: string | null;
  /** The account's own name, when the message shows a per-message profile's instead */
  personaAccountName: string | null;
  isGrouped: boolean;
  showDateSep: boolean;
  dateSepLabel: string;
  isSystemMessage: boolean;
  reactionVersion: number;
  isEdited: boolean;
  isRedacted: boolean;
  isPinned: boolean;
  canReply: boolean;
  canEdit: boolean;
  canRedact: boolean;
  canPin: boolean;
  canReact: boolean;
  isDecrypting: boolean;
  isUndecryptable: boolean;
  isSending: boolean;
  isFailed: boolean;
  sendError: string | null;
  optimisticBody: string | null;
  galleryEvents: EventEntry[] | null;
}

export function itemContainsEvent(item: TimelineItem, eventId: string): boolean {
  if (item.eventId === eventId) return true;
  return item.galleryEvents?.some((e) => entryEventId(e) === eventId) ?? false;
}

export type MemberLookup = (userId: string) => { name: string | null; avatarUrl: string | null };

export interface BuildContext {
  myId: string;
  roomPerms: RoomPermissions;
  pinnedIds: readonly string[];
  ignoredUsers: ReadonlySet<string>;
  lookupMember?: MemberLookup;
  decryptingIds?: ReadonlySet<string>;
}

export type BuildItemsSeed = {
  prevEvent?: EventEntry | null;
  dayStarts?: ReadonlySet<string>;
};

const galleryCache = new WeakMap<ImageGroup, EventEntry[]>();

export function galleryEntries(host: EventEntry, group: ImageGroup): EventEntry[] {
  const cached = galleryCache.get(group);
  if (cached) return cached;
  const entries = group.images.map((image): EventEntry => ({
    ...host,
    id: image.id,
    itemKey: image.itemKey,
    eventId: image.eventId,
    timestamp: image.timestamp,
    isEditable: image.isEditable,
    content: { type: 'image', media: image.media },
    inReplyTo: null,
    edited: image.edited,
    reactions: image.reactions,
    sendState: image.sendState,
    readBy: image.readBy,
    sendError: image.sendError,
    linkPreviews: null,
    group: null,
    grouped: false,
  }));
  galleryCache.set(group, entries);
  return entries;
}

export function buildItems(
  entries: TimelineEntry[],
  ctx: BuildContext,
  t: (key: string) => string,
  locale: string,
  optimisticRedactedIds: ReadonlySet<string> = EMPTY_REDACTED,
  optimisticEditBodies: ReadonlyMap<string, string> = EMPTY_EDITS,
  seed: BuildItemsSeed = {}
): TimelineItem[] {
  const { myId, roomPerms, pinnedIds, ignoredUsers, lookupMember, decryptingIds } = ctx;
  const items: TimelineItem[] = [];
  const events = entries.filter(isEventEntry);
  const dayStarts = seed.dayStarts ?? dayStartsOf(entries);
  const hasPrevious = seed.prevEvent != null;

  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    const isSystemMessage =
      event.content.type === 'membership' ||
      event.content.type === 'profileChange' ||
      event.content.type === 'state';
    const isCallEvent = event.content.type === 'call';

    const sender = event.sender;
    if (sender !== myId && !isSystemMessage && !isCallEvent && ignoredUsers.has(sender)) continue;

    const eventId = entryEventId(event);

    const senderId = sender;
    const ts = event.timestamp;
    const dateLabel = formatDateLabel(ts, t, locale);
    const showDateSep = dayStarts.has(event.id);

    const member = lookupMember?.(senderId);
    const accountName = event.senderName ?? member?.name ?? formatUserId(senderId);
    const persona = event.persona;
    const senderName = persona?.displayName ?? accountName;
    const senderAvatar = personaAvatar(persona, event.senderAvatar ?? member?.avatarUrl);

    const isGrouped = event.grouped && (items.length > 0 || hasPrevious);

    const isOptimisticallyRedacted = optimisticRedactedIds.has(eventId);
    const optimisticBody = optimisticEditBodies.get(eventId) ?? null;

    const shownImages = event.group
      ? galleryEntries(event, event.group).filter(
          (image) => !optimisticRedactedIds.has(entryEventId(image))
        )
      : [];
    const galleryEvents = shownImages.length >= 2 ? shownImages : null;

    items.push({
      event,
      eventId,
      isOwn: event.isOwn || senderId === myId,
      senderId,
      senderName,
      senderAvatar,
      personaAccountName: persona?.displayName ? accountName : null,
      isGrouped,
      showDateSep,
      dateSepLabel: dateLabel,
      isSystemMessage: isSystemMessage || isCallEvent,
      reactionVersion: (event.group?.reactions ?? event.reactions).reduce((n, r) => n + r.count, 0),
      isEdited: event.edited || optimisticBody !== null,
      isRedacted: event.content.type === 'redacted' || isOptimisticallyRedacted,
      isPinned: isPinnedEvent(pinnedIds, eventId),
      ...computeMessagePermissions(event, roomPerms),
      isDecrypting: event.content.type === 'unableToDecrypt' && !!decryptingIds?.has(eventId),
      isUndecryptable: event.content.type === 'unableToDecrypt' && !decryptingIds?.has(eventId),
      isSending: (galleryEvents ?? [event]).some((e) => e.sendState === 'sending'),
      isFailed: event.sendState === 'failed',
      sendError: event.sendState === 'failed' ? event.sendError : null,
      optimisticBody,
      galleryEvents,
    });
  }

  return items;
}

function galleryEventsEqual(a: TimelineItem, b: TimelineItem): boolean {
  const ga = a.galleryEvents;
  const gb = b.galleryEvents;
  if (!!ga !== !!gb) return false;
  if (!ga || !gb) return true;
  if (ga.length !== gb.length) return false;
  for (let i = 0; i < ga.length; i++) {
    if (ga[i] !== gb[i]) return false;
  }
  return true;
}

function itemsRenderEq(a: TimelineItem, b: TimelineItem): boolean {
  if (a.event !== b.event) return false;
  return (
    a.isRedacted === b.isRedacted &&
    a.reactionVersion === b.reactionVersion &&
    a.isEdited === b.isEdited &&
    a.isPinned === b.isPinned &&
    a.canReply === b.canReply &&
    a.canEdit === b.canEdit &&
    a.canRedact === b.canRedact &&
    a.canPin === b.canPin &&
    a.canReact === b.canReact &&
    a.senderName === b.senderName &&
    a.senderAvatar === b.senderAvatar &&
    a.personaAccountName === b.personaAccountName &&
    a.isGrouped === b.isGrouped &&
    a.showDateSep === b.showDateSep &&
    a.dateSepLabel === b.dateSepLabel &&
    (a.optimisticBody ?? null) === (b.optimisticBody ?? null) &&
    a.isSystemMessage === b.isSystemMessage &&
    galleryEventsEqual(a, b)
  );
}

export function mergePreservingIdentity(
  built: TimelineItem[],
  previous: TimelineItem[]
): TimelineItem[] {
  if (previous.length === 0) return built;
  const prevById = new Map<string, TimelineItem>();
  for (const item of previous) prevById.set(item.event.id, item);
  return built.map((item) => {
    const prev = prevById.get(item.event.id);
    return prev && itemsRenderEq(prev, item) ? prev : item;
  });
}

/** How long an undecryptable event shows as "decrypting..." while its keys may still arrive */
const DECRYPTING_MS = 5000;

/**
 * Undecryptable events seen for less than DECRYPTING_MS. The core retries decryption as keys
 * arrive, so they first show as "decrypting...".
 */
function useDecryptingIds(events: EventEntry[]): ReadonlySet<string> {
  const firstSeen = useRef(new Map<string, number>());
  const [now, setNow] = useState(() => Date.now());
  const ids = useMemo(() => {
    const seen = firstSeen.current;
    const current = Date.now();
    const result = new Set<string>();
    for (const event of events) {
      if (event.content.type !== 'unableToDecrypt') continue;
      const id = entryEventId(event);
      if (!seen.has(id)) seen.set(id, current);
      if (current - (seen.get(id) ?? current) < DECRYPTING_MS) result.add(id);
    }
    return result;
    // `now` re-evaluates the set when a window ends
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, now]);
  useEffect(() => {
    if (ids.size === 0) return undefined;
    const timer = window.setTimeout(() => setNow(Date.now()), DECRYPTING_MS);
    return () => window.clearTimeout(timer);
  }, [ids]);
  return ids;
}

function useTimelineDisplay(): TimelineDisplay {
  const groupImages = useAtomValue(groupImagesAtom);
  const showJoinLeave = useAtomValue(showJoinLeaveAtom);
  const showProfileChanges = useAtomValue(showProfileChangesAtom);
  const showStateEvents = useAtomValue(developerModeAtom);
  return useMemo(
    () => ({ groupImages, showJoinLeave, showProfileChanges, showStateEvents }),
    [groupImages, showJoinLeave, showProfileChanges, showStateEvents]
  );
}

export function useBuildContext(client: WizardClient, roomId: string | null): BuildContext {
  const myId = client.userId() ?? '';
  const details = useRoomDetails(roomId);
  const { data: settings } = useRoomSettings(roomId);
  const { data: members } = useMembers(roomId);
  const ignored = useIgnoredUsers();

  const ignoredUsers = useMemo(() => new Set(ignored), [ignored]);
  const roomPerms = useMemo(
    () => computeRoomPermissions(details, settings, myId),
    [details, settings, myId]
  );
  const pinnedIds = details?.pinnedEventIds;
  const lookupMember = useMemo<MemberLookup | undefined>(() => {
    if (!members) return undefined;
    const byId = new Map(members.map((m) => [m.userId, m]));
    return (userId) => {
      const member = byId.get(userId);
      return { name: member?.displayName ?? null, avatarUrl: member?.avatarUrl ?? null };
    };
  }, [members]);

  const context = useMemo(
    () => ({
      myId,
      roomPerms,
      pinnedIds: pinnedIds ?? [],
      ignoredUsers,
      lookupMember,
    }),
    [myId, roomPerms, pinnedIds, ignoredUsers, lookupMember]
  );
  return context;
}

function findUnread(entries: TimelineEntry[]): {
  firstUnread: string | null;
  readUpTo: string | null;
} {
  const marker = entries.findIndex((e) => e.kind === 'readMarker');
  if (marker === -1) return { firstUnread: null, readUpTo: null };
  let readUpTo: string | null = null;
  for (let i = marker - 1; i >= 0; i--) {
    const entry = entries[i];
    if (isReceiptAnchorEntry(entry)) {
      readUpTo = entryEventId(entry);
      break;
    }
  }
  const first = entries.slice(marker + 1).find(isEventEntry);
  return { firstUnread: first ? entryEventId(first) : null, readUpTo };
}

interface PendingJump {
  roomId: string;
  eventId: string;
  onLoad: (absIndex: number, eventId: string) => void;
  timer: ReturnType<typeof setTimeout>;
}

function isCollapsedAway(event: EventEntry, expanded: ReadonlySet<string>): boolean {
  const group = event.memberGroup;
  return !!group && group !== event.id && !expanded.has(group);
}

function indexOfEventId(
  events: EventEntry[],
  eventId: string,
  collapsedHeads?: ReadonlyMap<string, string>
): number {
  const index = events.findIndex(
    (e) => entryEventId(e) === eventId || e.group?.images.some((image) => image.eventId === eventId)
  );
  if (index !== -1 || !collapsedHeads) return index;
  return indexById(events, collapsedHeads.get(eventId));
}

interface WindowState {
  events: EventEntry[];
  range: ItemRange;
  epoch: number;
  source: string;
}

function initialRange(length: number): ItemRange {
  return { start: Math.max(length - PAGINATION_LIMIT, 0), end: length };
}

function indexById(events: EventEntry[], id: string | undefined): number {
  if (id === undefined) return -1;
  return events.findIndex((e) => e.id === id);
}

function indexOfShown(events: EventEntry[], entry: EventEntry | undefined): number {
  if (!entry) return -1;
  const index = indexById(events, entry.id);
  return index === -1 && entry.memberGroup ? indexById(events, entry.memberGroup) : index;
}

function adjustWindow(
  prev: WindowState,
  events: EventEntry[],
  atBottom: boolean,
  source: string
): WindowState {
  if (events.length === 0) {
    return { events, range: { start: 0, end: 0 }, epoch: prev.epoch, source };
  }
  if (prev.events.length === 0 || prev.range.end <= prev.range.start || prev.source !== source) {
    return { events, range: initialRange(events.length), epoch: prev.epoch + 1, source };
  }
  const startIdx = indexOfShown(events, prev.events[prev.range.start]);
  const endIdx = indexOfShown(events, prev.events[prev.range.end - 1]);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    if (prev.range.end === prev.events.length) {
      return { events, range: initialRange(events.length), epoch: prev.epoch, source };
    }
    const start = Math.min(prev.range.start, events.length);
    const end = Math.min(Math.max(prev.range.end, start), events.length);
    return {
      events,
      range: end > start ? { start, end } : initialRange(events.length),
      epoch: prev.epoch,
      source,
    };
  }
  let start = startIdx;
  let end = endIdx + 1;
  const lastGroup = events[endIdx].memberGroup;
  while (lastGroup && end < events.length && events[end].memberGroup === lastGroup) end++;
  const wasAtEnd = prev.range.end === prev.events.length;
  if (wasAtEnd && atBottom && end < events.length) {
    const appended = events.length - end;
    end = events.length;
    start = Math.min(start + appended, end - 1);
  }
  return { events, range: { start, end }, epoch: prev.epoch, source };
}

export interface UseTimelineResult {
  timeline: RoomTimeline | null;
  entries: TimelineEntry[];
  items: TimelineItem[];
  events: EventEntry[];
  buildContext: BuildContext;
  range: ItemRange;
  eventsLength: number;
  liveTimelineLinked: boolean;
  jumped: boolean;
  openAtIndex: number | null;
  canPaginateBack: boolean;
  rangeAtStart: boolean;
  rangeAtEnd: boolean;
  isPaginating: boolean;
  timelineResetEpoch: number;
  firstUnreadEventId: string | null;
  readUpToEventId: string | null;
  clearUnreadDivider: () => void;
  moveUnreadDivider: (eventId: string) => void;
  unreadStart: UnreadStart | null;
  setRange: (range: ItemRange) => void;
  handlePaginate: (backwards: boolean) => Promise<void>;
  getEventAtIndex: (index: number) => EventEntry | undefined;
  getEventIndex: (eventId: string) => number | undefined;
  loadEventTimeline: (
    eventId: string,
    onLoad: (absIndex: number, eventId: string) => void,
    onError: (err: Error | null) => void
  ) => Promise<void>;
  setInitialTimeline: () => void;
}

export interface UseTimelineOptions {
  kind?: TimelineKind;
  onScrollbackError?: (retry: () => void) => void;
  optimisticRedactedIds?: ReadonlySet<string>;
  optimisticEditBodies?: ReadonlyMap<string, string>;
  isAtBottom?: () => boolean;
  isAtScrollEnd?: () => boolean;
  expandedMemberGroups?: ReadonlySet<string>;
}

export function useTimeline(
  client: WizardClient,
  roomId: string,
  options: UseTimelineOptions = {}
): UseTimelineResult {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const baseKind = options.kind ?? MAIN_KIND;
  const [focus, setFocus] = useState<{ roomId: string; eventId: string } | null>(null);
  const focusEventId = focus?.roomId === roomId ? focus.eventId : null;
  const focusKind = useMemo<TimelineKind | null>(
    () => (focusEventId ? { type: 'event', eventId: focusEventId } : null),
    [focusEventId]
  );
  // Leaving a jumped-to message goes to the newest messages, not back to the first unread one
  const [jumpedIn, setJumpedIn] = useState<string | null>(null);
  if (focusEventId && jumpedIn !== roomId) setJumpedIn(roomId);
  const kind = focusKind ?? (jumpedIn === roomId && !options.kind ? LIVE_KIND : baseKind);
  const focusRef = useRef(focusEventId);
  focusRef.current = focusEventId;

  const optimisticRedactedIds = options.optimisticRedactedIds ?? EMPTY_REDACTED;
  const optimisticEditBodies = options.optimisticEditBodies ?? EMPTY_EDITS;
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const display = useTimelineDisplay();
  const core = useCoreTimeline(client, roomId, kind, true, display);
  const { entries, timeline } = core;
  const liveRef = useRef(core.live);
  liveRef.current = core.live;
  const events = useMemo(() => entries.filter(isEventEntry), [entries]);
  const expandedGroups = options.expandedMemberGroups ?? EMPTY_GROUPS;
  const shownEvents = useMemo(
    () =>
      events.some((e) => isCollapsedAway(e, expandedGroups))
        ? events.filter((e) => !isCollapsedAway(e, expandedGroups))
        : events,
    [events, expandedGroups]
  );
  const collapsedHeads = useMemo(() => {
    const heads = new Map<string, string>();
    for (const event of events) {
      if (event.memberGroup && isCollapsedAway(event, expandedGroups)) {
        heads.set(entryEventId(event), event.memberGroup);
        heads.set(event.id, event.memberGroup);
      }
    }
    return heads;
  }, [events, expandedGroups]);
  const collapsedHeadsRef = useRef(collapsedHeads);
  collapsedHeadsRef.current = collapsedHeads;
  const dayStarts = useMemo(() => dayStartsOf(entries), [entries]);
  const decryptingIds = useDecryptingIds(events);
  const baseContext = useBuildContext(client, roomId);
  const buildContext = useMemo(
    () => ({ ...baseContext, decryptingIds }),
    [baseContext, decryptingIds]
  );
  const eventsLength = shownEvents.length;

  const [windowState, setWindowState] = useState<WindowState>({
    events: [],
    range: { start: 0, end: 0 },
    epoch: 0,
    source: '',
  });
  const source = `${JSON.stringify(kind)}|${core.live}`;
  let currentWindow = windowState;
  if (windowState.events !== shownEvents) {
    currentWindow = adjustWindow(
      windowState,
      shownEvents,
      optionsRef.current.isAtBottom?.() ?? false,
      source
    );
    setWindowState(currentWindow);
  }
  const { range } = currentWindow;
  const windowRef = useRef(currentWindow);
  windowRef.current = currentWindow;

  const [ownAtStart, setOwnAtStart] = useState(false);
  const [isPaginating, setIsPaginating] = useState(false);
  const fetchingRef = useRef(false);
  const atStart = core.atStart || ownAtStart;
  const atStartRef = useRef(atStart);
  atStartRef.current = atStart;

  const [unread, setUnread] = useState<{ firstUnread: string | null; readUpTo: string | null }>({
    firstUnread: null,
    readUpTo: null,
  });
  const [unreadStart, setUnreadStart] = useState<UnreadStart | null>(null);
  if (core.unreadStart && !unreadStart) setUnreadStart(core.unreadStart);
  const [dividerCleared, setDividerCleared] = useState(false);
  const [movedDivider, setMovedDivider] = useState<string | null>(null);
  const checkedUnreadRef = useRef<string | null>(null);
  useEffect(() => {
    if (checkedUnreadRef.current === roomId || (!focusEventId && !timeline)) return;
    checkedUnreadRef.current = roomId;
    if (!focusEventId || options.kind) return;
    // Opened at a message before the first unread one was known
    void client
      .timelineOf(roomId, MAIN_KIND)
      .then((opened) => opened.unreadStart())
      .then((start) => {
        if (start && checkedUnreadRef.current === roomId) setUnreadStart(start);
      })
      .catch(() => undefined);
  }, [client, roomId, focusEventId, timeline, options.kind]);
  const unreadLatchRef = useRef(false);
  const unreadOldestRef = useRef<string | null>(null);

  // Reset state on room change so old data is never visible.
  const kindKey = JSON.stringify(kind);
  const baseKindKey = JSON.stringify(baseKind);
  useEffect(() => {
    setOwnAtStart(false);
    setIsPaginating(false);
    fetchingRef.current = false;
  }, [roomId, kindKey]);
  useEffect(() => {
    setFocus((prev) => (prev?.roomId === roomId ? prev : null));
    unreadLatchRef.current = false;
    unreadOldestRef.current = null;
    setUnread({ firstUnread: null, readUpTo: null });
    checkedUnreadRef.current = null;
    setUnreadStart(null);
    setDividerCleared(false);
    setMovedDivider(null);
    setJumpedIn(null);
  }, [roomId, baseKindKey]);

  // Until the read marker turns up, look again whenever older messages were loaded
  if (!unreadLatchRef.current && events.length > 0 && unreadOldestRef.current !== events[0].id) {
    unreadOldestRef.current = events[0].id;
    const found = findUnread(entries);
    if (found.readUpTo !== null || entries.some((e) => e.kind === 'readMarker')) {
      unreadLatchRef.current = true;
    }
    if (found.firstUnread !== unread.firstUnread || found.readUpTo !== unread.readUpTo) {
      setUnread(found);
    }
  }

  const clearUnreadDivider = useCallback(() => {
    unreadLatchRef.current = true;
    setDividerCleared(true);
  }, []);
  const moveUnreadDivider = useCallback((eventId: string) => {
    setMovedDivider(eventId);
    setDividerCleared(false);
  }, []);

  const prevItemsRef = useRef<TimelineItem[]>([]);
  const prevRoomRef = useRef(roomId);
  if (prevRoomRef.current !== roomId) {
    prevRoomRef.current = roomId;
    prevItemsRef.current = [];
  }
  const items = useMemo(() => {
    const start = Math.max(0, Math.min(range.start, eventsLength));
    const end = Math.max(start, Math.min(range.end, eventsLength));
    if (start >= end && eventsLength > 0) return prevItemsRef.current;
    const slice = shownEvents.slice(start, end);
    const prevEvent = start > 0 ? (shownEvents[start - 1] ?? null) : null;
    let built: TimelineItem[];
    try {
      built = buildItems(
        slice,
        buildContext,
        t,
        locale,
        optimisticRedactedIds,
        optimisticEditBodies,
        { prevEvent, dayStarts }
      );
    } catch (err) {
      console.error('[useTimeline] buildItems failed, keeping last render', err);
      return prevItemsRef.current;
    }
    const merged = mergePreservingIdentity(built, prevItemsRef.current);
    prevItemsRef.current = merged;
    return merged;
  }, [
    range.start,
    range.end,
    shownEvents,
    dayStarts,
    eventsLength,
    buildContext,
    t,
    locale,
    optimisticRedactedIds,
    optimisticEditBodies,
  ]);

  const setRange = useCallback((next: ItemRange) => {
    setWindowState((prev) => ({ ...prev, range: next }));
  }, []);

  const setInitialTimeline = useCallback(() => {
    if (focusRef.current) {
      setFocus(null);
      return;
    }
    if (!liveRef.current) {
      void timelineRef.current?.goLive();
      return;
    }
    setWindowState((prev) => ({
      ...prev,
      range: initialRange(prev.events.length),
      epoch: prev.epoch + 1,
    }));
  }, []);

  const timelineRef = useRef(timeline);
  timelineRef.current = timeline;

  const paginateOnce = useCallback(async (): Promise<boolean> => {
    const tl = timelineRef.current;
    if (!tl) return false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const reachedStart = await Promise.race([
        tl.paginateBack(PAGE_EVENTS),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('Scrollback request timed out')),
            PAGINATION_TIMEOUT_MS
          );
        }),
      ]);
      if (reachedStart) setOwnAtStart(true);
      return reachedStart;
    } finally {
      clearTimeout(timer);
    }
  }, []);

  const handlePaginate = useCallback(
    async (backwards: boolean) => {
      if (!backwards) {
        const tl = timelineRef.current;
        if (!tl || fetchingRef.current) return;
        const startedAt = focusRef.current;
        const atShownEnd = () =>
          windowRef.current.range.end === windowRef.current.events.length &&
          !!optionsRef.current.isAtScrollEnd?.();
        if (!focusRef.current && (liveRef.current || !atShownEnd())) return;
        fetchingRef.current = true;
        setIsPaginating(true);
        try {
          const atLive = await tl.paginateForward(PAGINATION_LIMIT);
          if (atLive && startedAt && focusRef.current === startedAt && atShownEnd()) setFocus(null);
        } catch {
          const { onScrollbackError } = optionsRef.current;
          if (onScrollbackError) onScrollbackError(() => void handlePaginate(backwards));
        } finally {
          fetchingRef.current = false;
          setIsPaginating(false);
        }
        return;
      }
      if (fetchingRef.current || atStartRef.current || !timelineRef.current) return;
      fetchingRef.current = true;
      setIsPaginating(true);
      const forRoom = roomId;
      try {
        await paginateOnce();
      } catch {
        if (forRoom !== prevRoomRef.current) return;
        const { onScrollbackError } = optionsRef.current;
        if (onScrollbackError) onScrollbackError(() => void handlePaginate(backwards));
      } finally {
        fetchingRef.current = false;
        setIsPaginating(false);
      }
    },
    [roomId, paginateOnce]
  );

  const getEventAtIndex = useCallback((index: number) => windowRef.current.events[index], []);
  const getEventIndex = useCallback((eventId: string) => {
    const index = indexOfEventId(windowRef.current.events, eventId, collapsedHeadsRef.current);
    return index === -1 ? undefined : index;
  }, []);

  const pendingJumpRef = useRef<PendingJump | null>(null);

  const finishJump = useCallback((jump: PendingJump) => {
    if (pendingJumpRef.current !== jump) return false;
    pendingJumpRef.current = null;
    clearTimeout(jump.timer);
    return true;
  }, []);

  useEffect(() => {
    const jump = pendingJumpRef.current;
    if (!jump || jump.roomId !== roomId || focusEventId !== jump.eventId) return;
    const index = indexOfEventId(shownEvents, jump.eventId, collapsedHeads);
    if (index === -1) return;
    finishJump(jump);
    setWindowState((prev) =>
      prev.events === shownEvents
        ? {
            ...prev,
            range: {
              start: Math.max(index - PAGINATION_LIMIT, 0),
              end: Math.min(index + PAGINATION_LIMIT, shownEvents.length),
            },
          }
        : prev
    );
    jump.onLoad(index, jump.eventId);
  }, [shownEvents, collapsedHeads, roomId, focusEventId, finishJump]);

  useEffect(
    () => () => {
      const jump = pendingJumpRef.current;
      if (jump) finishJump(jump);
    },
    [roomId, finishJump]
  );

  const loadEventTimeline = useCallback(
    async (
      eventId: string,
      onLoad: (absIndex: number, eventId: string) => void,
      onError: (err: Error | null) => void
    ) => {
      const index = getEventIndex(eventId);
      if (index !== undefined) {
        onLoad(index, eventId);
        return;
      }
      const previous = pendingJumpRef.current;
      if (previous) finishJump(previous);
      try {
        await client.eventSource(roomId, eventId);
      } catch (err) {
        onError(err instanceof Error ? err : null);
        return;
      }
      if (roomId !== prevRoomRef.current) return;
      const jump: PendingJump = {
        roomId,
        eventId,
        onLoad,
        timer: setTimeout(() => {
          if (!finishJump(jump)) return;
          setFocus(null);
          onError(null);
        }, PAGINATION_TIMEOUT_MS),
      };
      pendingJumpRef.current = jump;
      setFocus({ roomId, eventId });
    },
    [client, roomId, getEventIndex, finishJump]
  );

  return {
    timeline,
    entries,
    items,
    events,
    buildContext,
    range,
    eventsLength,
    liveTimelineLinked: focusEventId === null && core.live,
    jumped: focusEventId !== null,
    openAtIndex:
      core.openAt === null
        ? null
        : indexById(currentWindow.events, collapsedHeads.get(core.openAt) ?? core.openAt),
    canPaginateBack: !atStart,
    rangeAtStart: range.start === 0,
    rangeAtEnd: range.end === eventsLength,
    isPaginating: isPaginating || core.loading,
    timelineResetEpoch: currentWindow.epoch,
    firstUnreadEventId: dividerCleared
      ? null
      : (movedDivider ?? unreadStart?.eventId ?? unread.firstUnread),
    unreadStart,
    readUpToEventId: unread.readUpTo,
    clearUnreadDivider,
    moveUnreadDivider,
    setRange,
    handlePaginate,
    getEventAtIndex,
    getEventIndex,
    loadEventTimeline,
    setInitialTimeline,
  };
}

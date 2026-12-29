import {
  useRef,
  useEffect,
  useState,
  useCallback,
  useMemo,
  useLayoutEffect,
  type ComponentProps,
} from 'react';
import { useNavigate } from 'react-router-dom';
import type { WizardClient } from '@wizardchat/core';
import {
  ArrowUpIcon,
  CaretDownIcon,
  UploadIcon,
  ChatTeardropTextIcon,
  XIcon,
} from '@phosphor-icons/react';
import { atom, useAtom, useAtomValue, useSetAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { Tooltip } from '@/app/components/Tooltip';
import { SkeletonRow } from './SkeletonRow';
import { useFileDrop } from './useFileDrop';
import { formatUserId, isDmRoom } from '@/util/matrix';
import { scrollToBottom } from '@/util/dom';
import { useRoom, useRoomSettings, useTimeline as useLiveTimeline } from '@/app/data';
import { useCanSendMessage } from '@/app/hooks/useCanSendState';
import {
  messageLayoutAtom,
  editMessageAtom,
  emojiPickerAtom,
  mediaPanelOpenAtom,
  threadsPanelViewAtom,
  optimisticRedactedIdsAtom,
  optimisticEditBodiesAtom,
  reportMessageAtom,
  callUiAtom,
  callEffectiveViewAtom,
  callActionsAtom,
  isInCallAtom,
  roomSearchAtom,
  roomSearchResultsAtom,
  roomMessageSearcherAtom,
  globalSearchOpenAtom,
  pendingEventJumpAtom,
} from '@/app/store/atoms';
import type { RoomMessageMatch } from '@/app/store/atoms';
import { useRoomReceipts } from '@/app/hooks/useRoomReceipts';
import type { ReceiptUser } from '@/app/hooks/useRoomReceipts';
import { sendReadReceiptsAtom } from '@/app/store/atoms/settings';
import { markRoomAsRead } from '@/app/pages/client/markAsRead';
import {
  useTimeline,
  isReceiptAnchorEntry,
  itemContainsEvent,
  buildItems,
} from '@/app/hooks/useTimeline';
import type { TimelineItem } from '@/app/hooks/useTimeline';
import { itemMatchesQuery, useSearch } from '@/app/hooks/useSearch';
import { useToast } from '@/app/hooks/useToast';
import { useConfirm } from '@/app/hooks/useConfirm';
import { useVirtualPaginator } from '@/app/hooks/useVirtualPaginator';
import { useMessageHover } from './useMessageHover';
import {
  getIntersectionObserverEntry,
  useIntersectionObserver,
} from '@/app/hooks/useIntersectionObserver';
import { useRoomReadReceipts } from '@/app/hooks/useRoomReadReceipts';
import { DecryptionGate, Message } from './message';
import { toggleReaction } from './message/reactions';
import { editStateFor, publishTimelineEntries } from './message/editNavigation';
import {
  TimelineEntriesContext,
  entryBody,
  entryEventId,
  personaColorId,
  type EventEntry,
} from './message/entry';
import { useLoadedMembers } from './message/members';
import { MemberSummaryCollapse, MemberSummaryLine } from './message/memberSummary';
import { RoomMediaViewerProvider } from './message/RoomMediaViewer';
import { Composer, ComposerBlocked } from './composer';
import { RoomHeader } from './RoomHeader';
import { getErrorMessage } from '@/util/error';
import { AudioPlaybacks, AudioPlaybacksContext } from '@/app/hooks/useAudioPlayback';
import { ImagePacksProvider } from '@/app/hooks/useImagePacks';
import * as css from './Timeline.css';
import { scrollBehavior } from '@/app/hooks/useReducedMotion';

interface Props {
  client: WizardClient;
  roomId: string;
  hideHeader?: boolean;
}

const EMPTY_RECEIPTS: ReceiptUser[] = [];
const PAGINATION_LIMIT = 80;
const MAX_EMPTY_REFILLS = 5;
const STICK_TO_BOTTOM_PX = 4;
const AT_BOTTOM_PX = 100;
const EMPTY_SEARCH_ITEMS: TimelineItem[] = [];
const NO_EXPANDED_GROUPS: ReadonlySet<string> = new Set();

type LinePosition = 'above' | 'visible' | 'below' | null;

function UnreadDivider({
  onDismiss,
  onPassed,
  onPosition,
  label,
}: {
  onDismiss: () => void;
  onPassed: () => void;
  onPosition: (position: LinePosition) => void;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const hasBeenVisibleRef = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const above = entry.boundingClientRect.bottom <= (entry.rootBounds?.top ?? 0);
        onPosition(entry.isIntersecting ? 'visible' : above ? 'above' : 'below');
        if (entry.isIntersecting) {
          hasBeenVisibleRef.current = true;
        } else if (hasBeenVisibleRef.current && above) {
          // Divider has scrolled above the viewport - dismiss
          onPassed();
        }
      },
      { root: el.closest(`.${css.timelineContainer}`), threshold: 0 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [onPassed, onPosition]);
  useEffect(() => () => onPosition(null), [onPosition]);

  return (
    <div ref={ref} className={css.unreadDivider}>
      <div className={css.unreadDividerLines} />
      <span className={css.unreadDividerLabel}>{label}</span>
      <div className={css.unreadDividerRight}>
        <div className={css.unreadDividerLines} />
        <button
          type="button"
          className={css.unreadDividerDismiss}
          onClick={onDismiss}
          aria-label="Dismiss"
        >
          <XIcon size={12} weight="bold" />
        </button>
      </div>
    </div>
  );
}

const LIVE_KIND = { type: 'main' } as const;

export function Timeline({ client, roomId, hideHeader }: Props) {
  const { t, i18n } = useTranslation();
  const layout = useAtomValue(messageLayoutAtom);
  const toast = useToast();

  const confirmDialog = useConfirm();
  const [, setEditMessage] = useAtom(editMessageAtom);
  const [, setEmojiPicker] = useAtom(emojiPickerAtom);
  const setThreadsPanelView = useSetAtom(threadsPanelViewAtom);
  const setMediaPanelOpen = useSetAtom(mediaPanelOpenAtom);
  const openAllMedia = useCallback(() => setMediaPanelOpen(true), [setMediaPanelOpen]);
  const setReport = useSetAtom(reportMessageAtom);

  const [optimisticRedactedIds, setOptimisticRedactedIds] = useAtom(optimisticRedactedIdsAtom);
  const optimisticEditBodies = useAtomValue(optimisticEditBodiesAtom);

  const atBottomRef = useRef(true);
  const followsRef = useRef(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(false);
  const isAtEnd = useCallback(() => {
    const el = scrollRef.current;
    if (!el || stickToBottomRef.current) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight <= AT_BOTTOM_PX;
  }, []);

  const [expandedGroups, setExpandedGroups] = useState<{
    roomId: string;
    ids: ReadonlySet<string>;
  }>({ roomId, ids: new Set() });
  const expandedMemberGroups =
    expandedGroups.roomId === roomId ? expandedGroups.ids : NO_EXPANDED_GROUPS;
  const setMemberGroupExpanded = useCallback(
    (groupId: string, expand: boolean) => {
      setExpandedGroups((prev) => {
        const ids = new Set(prev.roomId === roomId ? prev.ids : []);
        if (expand) ids.add(groupId);
        else ids.delete(groupId);
        return { roomId, ids };
      });
    },
    [roomId]
  );

  const {
    timeline,
    entries,
    items,
    events,
    buildContext,
    range,
    eventsLength,
    liveTimelineLinked,
    jumped,
    openAtIndex,
    canPaginateBack,
    isPaginating,
    rangeAtStart,
    rangeAtEnd,
    timelineResetEpoch,
    firstUnreadEventId,
    readUpToEventId,
    clearUnreadDivider,
    moveUnreadDivider,
    unreadStart,
    setRange,
    handlePaginate,
    getEventAtIndex,
    getEventIndex,
    loadEventTimeline,
    setInitialTimeline,
  } = useTimeline(client, roomId, {
    onScrollbackError: (retry) => {
      toast.error(t('timeline.loadFailed'), {
        actionLabel: t('common.retry'),
        onClick: retry,
      });
    },
    optimisticRedactedIds,
    optimisticEditBodies,
    expandedMemberGroups,
    isAtBottom: () => (followsRef.current = atBottomRef.current && isAtEnd()),
    isAtScrollEnd: () => {
      const el = scrollRef.current;
      return !!el && el.scrollHeight - el.scrollTop - el.clientHeight <= STICK_TO_BOTTOM_PX;
    },
  });

  // After a jump the window shows older messages; sending and arrow-up editing stay on the
  // live timeline
  const live = useLiveTimeline(client, roomId, LIVE_KIND, !liveTimelineLinked);
  const liveEntries = liveTimelineLinked ? entries : live.entries;
  const sendTimeline = jumped ? live.timeline : timeline;
  useEffect(() => publishTimelineEntries(roomId, null, liveEntries), [roomId, liveEntries]);

  const entriesById = useMemo(() => {
    const map = new Map<string, EventEntry>();
    for (const event of events) map.set(entryEventId(event), event);
    return map;
  }, [events]);
  const [entriesAtom] = useState(() => atom<ReadonlyMap<string, EventEntry>>(entriesById));
  const setEntries = useSetAtom(entriesAtom);
  useLayoutEffect(() => setEntries(entriesById), [entriesById, setEntries]);
  const eventsRef = useRef(entriesById);
  eventsRef.current = entriesById;

  const [audioPlaybacks] = useState(() => new AudioPlaybacks());
  useEffect(() => () => audioPlaybacks.stopAll(), [audioPlaybacks, roomId]);
  useEffect(
    () =>
      audioPlaybacks.stopDeleted(
        (id) => optimisticRedactedIds.has(id) || entriesById.get(id)?.content.type === 'redacted'
      ),
    [audioPlaybacks, entriesById, optimisticRedactedIds]
  );

  const callActions = useAtomValue(callActionsAtom);
  const callUi = useAtomValue(callUiAtom);
  const isInCall = useAtomValue(isInCallAtom);
  const callActiveInRoom = callUi.roomId === roomId && isInCall;

  const room = useRoom(roomId);
  const myUserId = client.userId();
  const othersInCall = !!room?.callParticipants.some((userId) => userId !== myUserId);
  const inCallElsewhere = !!room?.inCallElsewhere;

  const handleStartCall = useCallback(
    async (targetRoomId: string, ring: boolean) => {
      if (isInCall && callUi.roomId === targetRoomId) {
        return;
      }
      await callActions?.start(targetRoomId, { voiceOnly: true, presentation: 'room', ring });
    },
    [isInCall, callUi.roomId, callActions]
  );

  const receiptMap = useRoomReceipts(client, roomId, entries);
  const members = useLoadedMembers(roomId);

  const isInvite = room?.isInvite === true;

  const isDm = isDmRoom(room);
  const dmPartnerId = isDm ? (room?.dmUserId ?? null) : null;
  const dmPartnerName = dmPartnerId
    ? (members.get(dmPartnerId)?.displayName ?? formatUserId(dmPartnerId))
    : null;

  const { data: roomSettings } = useRoomSettings(roomId);
  const canSendMessage = useCanSendMessage(roomId);
  const tombstoneReplacementRoomId = roomSettings?.tombstone?.replacementRoom ?? null;
  const predecessorRoomId = roomSettings?.predecessor ?? null;

  const navigate = useNavigate();

  const [joiningReplacement, setJoiningReplacement] = useState(false);
  const replacedRoom = useRoom(tombstoneReplacementRoomId);
  const isInReplacement = !!replacedRoom && !replacedRoom.isInvite;

  const handleJoinReplacement = useCallback(async () => {
    if (!tombstoneReplacementRoomId) return;
    setJoiningReplacement(true);
    try {
      const joined = await client.joinUpgradedRoom(roomId);
      navigate(`/r/${encodeURIComponent(joined)}`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setJoiningReplacement(false);
    }
  }, [tombstoneReplacementRoomId, roomId, client, navigate, toast]);

  const handleOpenReplacement = useCallback(() => {
    if (!tombstoneReplacementRoomId) return;
    navigate(`/r/${encodeURIComponent(tombstoneReplacementRoomId)}`);
  }, [tombstoneReplacementRoomId, navigate]);

  const handleOpenPredecessor = useCallback(() => {
    if (!predecessorRoomId) return;
    navigate(`/r/${encodeURIComponent(predecessorRoomId)}`);
  }, [predecessorRoomId, navigate]);

  const getSearchItems = useMemo(() => {
    let cache: TimelineItem[] | null = null;
    return () => {
      if (!client || !roomId) return EMPTY_SEARCH_ITEMS;
      cache ??= buildItems(
        events,
        buildContext,
        t,
        i18n.language,
        optimisticRedactedIds,
        optimisticEditBodies,
        { prevEvent: undefined }
      );
      return cache;
    };
  }, [
    i18n.language,
    t,
    optimisticRedactedIds,
    optimisticEditBodies,
    events,
    client,
    roomId,
    buildContext,
  ]);
  const roomSearchOpen = useAtomValue(roomSearchAtom)?.roomId === roomId;
  const searchItems = useMemo(
    () => (roomSearchOpen ? getSearchItems() : EMPTY_SEARCH_ITEMS),
    [roomSearchOpen, getSearchItems]
  );

  const {
    search,
    filteredItems,
    activeItemIndex,
    setQuery,
    goToNext,
    goToPrev,
    clear: clearSearch,
    isSearching,
  } = useSearch(searchItems);

  const bodyRef = useRef<HTMLDivElement>(null);
  const pinnedEventIdRef = useRef<string | null>(null);
  const atBottomAnchorRef = useRef<HTMLElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  atBottomRef.current = atBottom && !jumped;
  const handlePaginateRef = useRef(handlePaginate);
  handlePaginateRef.current = handlePaginate;
  const atLiveEndRef = useRef(liveTimelineLinked && rangeAtEnd);
  atLiveEndRef.current = liveTimelineLinked && rangeAtEnd;
  const showScrollBtn = !atBottom && !isSearching;

  const scrollToBottomRef = useRef({
    count: 0,
    smooth: true,
  });
  const forceScrollToBottomRef = useRef({
    count: 0,
    smooth: false,
  });

  const { getItems, scrollToItem, observeBackAnchor, observeFrontAnchor, checkAnchors } =
    useVirtualPaginator({
      count: eventsLength,
      limit: PAGINATION_LIMIT,
      range,
      onRangeChange: setRange,
      getScrollElement: useCallback(() => scrollRef.current, []),
      getItemElement: useCallback(
        (index: number) =>
          (scrollRef.current?.querySelector(`[data-message-item="${index}"]`) as HTMLElement) ??
          undefined,
        []
      ),
      onEnd: useCallback(
        (back: boolean) => {
          handlePaginate(back);
        },
        [handlePaginate]
      ),
    });

  const refillRef = useRef({ roomId, length: 0, empty: 0 });
  useEffect(() => {
    const refill = refillRef.current;
    if (refill.roomId !== roomId) Object.assign(refill, { roomId, length: 0, empty: 0 });
    if (isPaginating) {
      refill.length = eventsLength;
      return undefined;
    }
    refill.empty = eventsLength > refill.length ? 0 : refill.empty + 1;
    refill.length = eventsLength;
    if (refill.empty > MAX_EMPTY_REFILLS) return undefined;
    const frame = requestAnimationFrame(checkAnchors);
    return () => cancelAnimationFrame(frame);
  }, [roomId, isPaginating, eventsLength, checkAnchors]);

  const latestEventId = useMemo(() => {
    for (let i = events.length - 1; i >= 0; i--) {
      const id = events[i].eventId;
      if (id) return id;
    }
    return null;
  }, [events]);
  const sendReadReceipt = useRoomReadReceipts(timeline, liveTimelineLinked ? latestEventId : null);

  const callView = useAtomValue(callEffectiveViewAtom);
  const isCovered =
    isSearching || (!hideHeader && callUi.roomId === roomId && callView === 'fullscreen');
  const isCoveredRef = useRef(isCovered);
  isCoveredRef.current = isCovered;
  const placeRef = useRef<string | null>(null);
  const placeLostRef = useRef(false);
  const lastReadRef = useRef<string | null>(null);
  const latestEventIdRef = useRef(latestEventId);
  latestEventIdRef.current = latestEventId;
  const canRead = useCallback(
    () =>
      document.hasFocus() &&
      atBottomRef.current &&
      !isCoveredRef.current &&
      !placeLostRef.current &&
      isAtEnd(),
    [isAtEnd]
  );
  const sendReadReceiptIfAtBottom = useCallback(() => {
    if (!canRead()) return;
    lastReadRef.current = latestEventIdRef.current;
    sendReadReceipt();
  }, [canRead, sendReadReceipt]);

  useEffect(() => {
    if (items.length > 0 && !isCovered) sendReadReceiptIfAtBottom();
  }, [items, isCovered, sendReadReceiptIfAtBottom]);

  // The first message that arrived while you weren't reading gets the divider
  useEffect(() => {
    if (!lastReadRef.current || canRead()) return;
    const readUpTo = events.findIndex((event) => entryEventId(event) === lastReadRef.current);
    if (readUpTo === -1) return;
    const first = events
      .slice(readUpTo + 1)
      .find((event) => event.eventId && event.sender !== myUserId && isReceiptAnchorEntry(event));
    if (!first) return;
    lastReadRef.current = null;
    moveUnreadDivider(entryEventId(first));
  }, [events, myUserId, canRead, moveUnreadDivider]);

  const tryAutoMarkAsRead = useCallback(() => {
    requestAnimationFrame(() => sendReadReceiptIfAtBottom());
  }, [sendReadReceiptIfAtBottom]);

  const atBottomDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const debounceSetAtBottom = useCallback((entry: IntersectionObserverEntry) => {
    if (entry.isIntersecting) {
      if (atBottomDebounceRef.current !== null) {
        clearTimeout(atBottomDebounceRef.current);
        atBottomDebounceRef.current = null;
      }
      return;
    }
    if (atBottomDebounceRef.current !== null) return;
    atBottomDebounceRef.current = setTimeout(() => {
      atBottomDebounceRef.current = null;
      setAtBottom(false);
    }, 1000);
  }, []);

  useIntersectionObserver(
    useCallback(
      (entries: IntersectionObserverEntry[]) => {
        const target = atBottomAnchorRef.current;
        if (!target) return;
        const targetEntry = getIntersectionObserverEntry(target, entries);
        if (targetEntry) {
          debounceSetAtBottom(targetEntry);
          if (targetEntry.isIntersecting && atLiveEndRef.current) {
            setAtBottom(true);
            tryAutoMarkAsRead();
          }
        }
      },
      [debounceSetAtBottom, tryAutoMarkAsRead]
    ),
    useCallback(
      () => ({
        root: scrollRef.current,
        rootMargin: `${AT_BOTTOM_PX}px`,
      }),
      []
    ),
    useCallback(() => atBottomAnchorRef.current, [])
  );

  const [flashEventId, setFlashEventId] = useState<string | null>(null);

  const [focusItem, setFocusItem] = useState<{ index: number; scrollTo: boolean } | undefined>();

  const [roomSearch, setRoomSearch] = useAtom(roomSearchAtom);
  const [pendingJump, setPendingJump] = useAtom(pendingEventJumpAtom);

  const handleJumpToEvent = useCallback(
    async (eventId: string, flash: boolean = true) => {
      if (isSearching) {
        setRoomSearch(null);
        setPendingJump({ roomId, eventId });
        return;
      }
      stickToBottomRef.current = false;
      pinnedEventIdRef.current = eventId;
      const absIndex = getEventIndex(eventId);
      if (typeof absIndex === 'number') {
        scrollToItem(absIndex, {
          behavior: scrollBehavior() === 'smooth' ? 'smooth' : 'auto',
          align: 'center',
          stopInView: true,
        });
        if (flash) {
          setFlashEventId(eventId);
          setTimeout(() => setFlashEventId(null), 1600);
        }
        return;
      }
      setAtBottom(false);
      loadEventTimeline(
        eventId,
        (idx) => {
          placeLostRef.current = false;
          setAtBottom(false);
          setFocusItem({ index: idx, scrollTo: true });
          if (flash) {
            setFlashEventId(eventId);
            setTimeout(() => setFlashEventId(null), 1600);
          }
        },
        () => {}
      );
    },
    [
      isSearching,
      setRoomSearch,
      setPendingJump,
      roomId,
      getEventIndex,
      scrollToItem,
      loadEventTimeline,
    ]
  );

  useEffect(() => {
    if (!pendingJump || pendingJump.roomId !== roomId) return;
    const timer = setTimeout(() => {
      setPendingJump(null);
      void handleJumpToEvent(pendingJump.eventId);
    }, 0);
    return () => clearTimeout(timer);
  }, [pendingJump, roomId, handleJumpToEvent, setPendingJump]);

  useLayoutEffect(() => {
    if (focusItem?.scrollTo) {
      scrollToItem(focusItem.index, {
        behavior: 'instant',
        align: 'center',
        stopInView: true,
      });
    }
    const timer = setTimeout(() => {
      setFocusItem((current) => (current === focusItem ? undefined : current));
    }, 2000);
    return () => clearTimeout(timer);
  }, [focusItem, scrollToItem]);

  const [unreadSeen, setUnreadSeen] = useState(false);
  const [unreadLine, setUnreadLine] = useState<LinePosition>(null);
  useEffect(() => () => setUnreadSeen(false), [roomId]);
  const handleUnreadLine = useCallback((position: LinePosition) => {
    setUnreadLine(position);
    if (position === 'visible') setUnreadSeen(true);
  }, []);
  const unreadIndex = unreadStart?.eventId ? getEventIndex(unreadStart.eventId) : undefined;
  const unreadAbove = unreadLine
    ? unreadLine === 'above'
    : unreadIndex !== undefined
      ? unreadIndex < range.start
      : events.length > 0 && events[0].timestamp > (unreadStart?.timestamp ?? 0);
  const showUnreadBar = !!unreadStart && !unreadSeen && !isSearching && unreadAbove;

  const handleJumpToUnread = useCallback(async () => {
    const eventId =
      unreadStart?.eventId ??
      (await client
        .timelineOf(roomId, { type: 'unread' })
        .then((opened) => opened.unreadStart())
        .then((start) => start?.eventId)
        .catch(() => null));
    if (eventId) await handleJumpToEvent(eventId, false);
    else toast.error(t('timeline.loadFailed'));
  }, [client, roomId, unreadStart, handleJumpToEvent, toast, t]);

  const sendReadReceipts = useAtomValue(sendReadReceiptsAtom);
  const handleDismissUnread = useCallback(() => {
    setUnreadSeen(true);
    void markRoomAsRead(client, roomId, sendReadReceipts);
  }, [client, roomId, sendReadReceipts]);

  const handleJumpToLatest = useCallback(() => {
    setInitialTimeline();
    placeRef.current = null;
    placeLostRef.current = false;
    pinnedEventIdRef.current = null;
    stickToBottomRef.current = true;
    forceScrollToBottomRef.current.count += 1;
    forceScrollToBottomRef.current.smooth = false;
  }, [setInitialTimeline]);

  const handleSearchClose = useCallback(() => {
    clearSearch();
    handleJumpToLatest();
  }, [clearSearch, handleJumpToLatest]);

  const setRoomSearchResults = useSetAtom(roomSearchResultsAtom);
  const setGlobalSearchOpen = useSetAtom(globalSearchOpenAtom);
  const searchQueryForRoom = roomSearch?.roomId === roomId ? roomSearch.query : null;
  const searchOpenRef = useRef(false);
  useEffect(() => {
    if (searchQueryForRoom !== null) {
      searchOpenRef.current = true;
      setQuery(searchQueryForRoom);
    } else if (searchOpenRef.current) {
      searchOpenRef.current = false;
      handleSearchClose();
    }
  }, [searchQueryForRoom, setQuery, handleSearchClose]);

  useEffect(() => {
    if (searchQueryForRoom === null) return;
    setRoomSearchResults({
      roomId,
      matchCount: isSearching ? search.matchIndices.length : 0,
      activeMatch: search.activeMatch,
      next: goToNext,
      prev: goToPrev,
    });
  }, [
    searchQueryForRoom,
    roomId,
    isSearching,
    search.matchIndices.length,
    search.activeMatch,
    goToNext,
    goToPrev,
    setRoomSearchResults,
  ]);

  const setMessageSearcher = useSetAtom(roomMessageSearcherAtom);
  useEffect(() => {
    setMessageSearcher({
      roomId,
      find: (query, limit) => {
        const matches: RoomMessageMatch[] = [];
        let total = 0;
        const allItems = getSearchItems();
        for (let i = allItems.length - 1; i >= 0; i--) {
          const item = allItems[i];
          if (!itemMatchesQuery(item, query)) continue;
          total++;
          if (matches.length < limit) {
            matches.push({
              eventId: item.eventId,
              senderName: item.senderName,
              senderAvatar: item.senderAvatar,
              senderColorId: personaColorId(item.event.persona, item.senderId),
              personaAccountName: item.personaAccountName,
              body: entryBody(item.event),
              ts: item.event.timestamp,
            });
          }
        }
        return { matches, total };
      },
      jumpTo: (eventId) => void handleJumpToEvent(eventId),
    });
  }, [roomId, getSearchItems, handleJumpToEvent, setMessageSearcher]);
  useEffect(
    () => () => setMessageSearcher((prev) => (prev?.roomId === roomId ? null : prev)),
    [roomId, setMessageSearcher]
  );

  useEffect(
    () => () => {
      setRoomSearch((prev) => (prev?.roomId === roomId ? null : prev));
      setRoomSearchResults((prev) => (prev?.roomId === roomId ? null : prev));
    },
    [roomId, setRoomSearch, setRoomSearchResults]
  );

  const epoch = timelineResetEpoch;
  const initialScrollDoneRef = useRef(false);
  useLayoutEffect(() => {
    if (initialScrollDoneRef.current) return;
    if (epoch === 0) return;
    const scrollEl = scrollRef.current;
    if (!scrollEl) return;
    if (eventsLength === 0) return;
    initialScrollDoneRef.current = true;
    if (openAtIndex !== null) {
      const readIndex = readUpToEventId ? getEventIndex(readUpToEventId) : undefined;
      const absIndex = readIndex ?? (openAtIndex === -1 ? undefined : openAtIndex);
      if (typeof absIndex === 'number') {
        atBottomRef.current = false;
        setAtBottom(false);
        scrollToItem(absIndex, {
          behavior: 'instant',
          align: 'start',
          stopInView: true,
        });
        return;
      }
    }
    stickToBottomRef.current = true;
    scrollToBottom(scrollEl, 'instant');
  }, [epoch, eventsLength, openAtIndex, readUpToEventId, scrollToItem, getEventIndex]);

  const showsLiveRef = useRef(liveTimelineLinked);
  const firstEventRef = useRef<string | null>(null);
  // SDK workaround (0.21): after a gap in the sync only the newest messages stay, so go back to your place
  useLayoutEffect(() => {
    const first = firstEventRef.current;
    firstEventRef.current = events[0]?.id ?? null;
    const place = placeRef.current;
    if (!place || !first || events.length === 0) return;
    if (!liveTimelineLinked || !showsLiveRef.current) return;
    if (events.some((event) => event.id === first) || getEventIndex(place) !== undefined) return;
    placeRef.current = null;
    placeLostRef.current = true;
    void handleJumpToEvent(place, false);
  }, [events, liveTimelineLinked, getEventIndex, handleJumpToEvent]);
  useEffect(() => {
    const wasLive = showsLiveRef.current;
    showsLiveRef.current = liveTimelineLinked;
    if (liveTimelineLinked && !wasLive && !jumped) handleJumpToLatest();
  }, [liveTimelineLinked, jumped, handleJumpToLatest]);

  const scrollToBottomCount = scrollToBottomRef.current.count;
  const forceScrollToBottom = forceScrollToBottomRef.current.count > 0;
  useLayoutEffect(() => {
    if (forceScrollToBottom) {
      const forceSmooth = forceScrollToBottomRef.current.smooth;
      forceScrollToBottomRef.current.count = 0;
      const scrollEl = scrollRef.current;
      if (scrollEl) {
        scrollToBottom(
          scrollEl,
          forceSmooth && scrollBehavior() === 'smooth' ? 'smooth' : 'instant'
        );
      }
      return;
    }
    if (scrollToBottomCount > 0) {
      if (!atBottomRef.current || !atLiveEndRef.current) return;
      const scrollEl = scrollRef.current;
      if (scrollEl) {
        scrollToBottom(
          scrollEl,
          scrollToBottomRef.current.smooth && scrollBehavior() === 'smooth' ? 'smooth' : 'instant'
        );
      }
    }
  }, [forceScrollToBottom, scrollToBottomCount, items]);

  useEffect(() => {
    const scrollEl = scrollRef.current;
    const body = bodyRef.current;
    if (!scrollEl || !body || typeof ResizeObserver === 'undefined') return;
    let lastTop = scrollEl.scrollTop;
    const pinnedElement = () => {
      const id = pinnedEventIdRef.current;
      const index = id ? getEventIndex(id) : undefined;
      return index === undefined
        ? null
        : body.querySelector<HTMLElement>(`[data-message-item="${index}"]`);
    };
    const updateAnchoring = () => {
      scrollEl.style.overflowAnchor =
        stickToBottomRef.current && atLiveEndRef.current ? 'none' : 'auto';
    };
    const notePlace = () => {
      if (isAtEnd()) {
        placeRef.current = null;
        return;
      }
      const { left, top, width, height } = scrollEl.getBoundingClientRect();
      const row = document
        .elementsFromPoint(left + width / 2, top + height / 2)
        .map((el) => el.closest<HTMLElement>('[data-message-item]'))
        .find((el) => el && body.contains(el));
      if (row?.dataset.eventId) placeRef.current = row.dataset.eventId;
    };
    let noting = 0;
    const onScroll = () => {
      cancelAnimationFrame(noting);
      noting = requestAnimationFrame(notePlace);
      const distance = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight;
      if (distance <= STICK_TO_BOTTOM_PX) {
        stickToBottomRef.current = atLiveEndRef.current;
        if (!atLiveEndRef.current) void handlePaginateRef.current(false);
      } else if (scrollEl.scrollTop < lastTop) stickToBottomRef.current = false;
      lastTop = scrollEl.scrollTop;
      updateAnchoring();
    };
    const observer = new ResizeObserver(() => {
      if (stickToBottomRef.current && atLiveEndRef.current) {
        scrollToBottom(scrollEl, 'instant');
      } else {
        const pinned = pinnedElement();
        if (pinned && pinned.offsetHeight <= scrollEl.clientHeight) {
          pinned.scrollIntoView({ block: 'center', behavior: 'instant' });
        }
      }
      lastTop = scrollEl.scrollTop;
    });
    observer.observe(body);
    observer.observe(scrollEl);
    const unpin = () => {
      pinnedEventIdRef.current = null;
      if (!placeLostRef.current) return;
      placeLostRef.current = false;
      tryAutoMarkAsRead();
    };
    const userScrollEvents = ['wheel', 'touchstart', 'mousedown', 'keydown'] as const;

    scrollEl.addEventListener('scroll', onScroll, { passive: true });
    userScrollEvents.forEach((type) => scrollEl.addEventListener(type, unpin, { passive: true }));
    return () => {
      cancelAnimationFrame(noting);
      observer.disconnect();
      scrollEl.removeEventListener('scroll', onScroll);
      userScrollEvents.forEach((type) => scrollEl.removeEventListener(type, unpin));
    };
  }, [isInvite, getEventIndex, isAtEnd, tryAutoMarkAsRead]);

  const liveIdsRef = useRef(new Set<string>());
  const lastEventRef = useRef<string | null>(null);
  const liveArrival = useMemo(() => {
    const prevLast = lastEventRef.current;
    const last = events[events.length - 1]?.id ?? null;
    lastEventRef.current = last;
    if (!prevLast || !last || prevLast === last) return null;
    const prevIndex = events.findIndex((e) => e.id === prevLast);
    if (prevIndex === -1) return null;
    for (let i = prevIndex + 1; i < events.length; i++) liveIdsRef.current.add(events[i].id);
    return events[events.length - 1];
  }, [events]);

  useLayoutEffect(() => {
    if (!liveArrival) return;
    if (followsRef.current && atLiveEndRef.current) {
      const scrollEl = scrollRef.current;
      if (scrollEl) scrollToBottom(scrollEl, 'instant');
      tryAutoMarkAsRead();
    }
  }, [liveArrival, tryAutoMarkAsRead]);

  useEffect(() => {
    window.addEventListener('focus', tryAutoMarkAsRead);
    return () => window.removeEventListener('focus', tryAutoMarkAsRead);
  }, [tryAutoMarkAsRead]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault();
        setGlobalSearchOpen(false);
        setRoomSearch((prev) => ({
          roomId,
          query: prev?.roomId === roomId ? prev.query : '',
          openedAt: Date.now(),
        }));
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [roomId, setRoomSearch, setGlobalSearchOpen]);

  const [droppedFile, setDroppedFile] = useState<File[] | null>(null);
  const { isDragging, dropProps } = useFileDrop(setDroppedFile);
  const clearDroppedFile = useCallback(() => setDroppedFile(null), []);

  const [hoveredEventId, handleHover] = useMessageHover();

  const [replyTo, setReplyTo] = useState<EventEntry | null>(null);

  const handleEdit = useCallback(
    (event: EventEntry) => {
      if (event.sendState === 'failed') {
        toast.info(t('timeline.editNotSent'));
        return;
      }
      setEditMessage(editStateFor(event, roomId));
    },
    [roomId, setEditMessage, toast, t]
  );

  const handleDelete = useCallback(
    (event: EventEntry) => {
      const eventId = entryEventId(event);
      confirmDialog({
        title: t('timeline.deleteMessage'),
        message: t('timeline.deleteMessageConfirm'),
        danger: true,
      }).then((ok) => {
        if (!ok || !timeline) return;
        setOptimisticRedactedIds((prev) => new Set([...prev, eventId]));

        const clearOptimisticRedacted = () => {
          setOptimisticRedactedIds((prev) => {
            if (!prev.has(eventId)) return prev;
            const next = new Set(prev);
            next.delete(eventId);
            return next;
          });
        };

        timeline.redact(event.itemKey).then(
          () => {
            // Keep the event hidden until the redaction is reflected locally,
            // then drop the optimistic entry so the set doesn't grow unbounded.
            const deadline = Date.now() + 3000;
            const poll = () => {
              const current = eventsRef.current.get(eventId);
              const redacted = !current || current.content.type === 'redacted';
              if (redacted || Date.now() >= deadline) {
                clearOptimisticRedacted();
              } else {
                setTimeout(poll, 200);
              }
            };
            poll();
          },
          (err) => {
            clearOptimisticRedacted();
            toast.error(t('common.error', { error: getErrorMessage(err) }));
          }
        );
      });
    },
    [timeline, confirmDialog, setOptimisticRedactedIds, toast, t]
  );

  const handleReport = useCallback(
    (event: EventEntry) => {
      const eventId = event.eventId;
      if (!eventId) return;
      new Promise<string | null>((resolve) => {
        setReport({
          open: true,
          roomId,
          eventId,
          senderId: event.sender,
          resolve,
        });
      }).then((reason) => {
        if (reason === null) return;
        client
          .reportEvent(roomId, eventId, reason)
          .catch((err) => toast.error(t('common.error', { error: getErrorMessage(err) })));
      });
    },
    [client, roomId, setReport, toast, t]
  );

  const handleResend = useCallback(
    (event: EventEntry) => {
      timeline?.retrySend(event.itemKey).catch((err) => {
        console.error('[Timeline] resend failed', err);
        toast.error(t('common.error', { error: getErrorMessage(err) }));
      });
    },
    [timeline, toast, t]
  );

  const handleCancel = useCallback(
    (event: EventEntry) => {
      timeline?.redact(event.itemKey).catch((err) => {
        console.error('[Timeline] cancelling the send failed', err);
      });
    },
    [timeline]
  );

  const handleThreadClick = useCallback(
    (event: EventEntry) => {
      if (!event.eventId) return;
      setThreadsPanelView({ type: 'thread', rootEventId: event.eventId });
    },
    [setThreadsPanelView]
  );

  const handleReact = useCallback(
    (event: EventEntry, anchorEl?: HTMLElement) => {
      let anchorRect: { x: number; y: number; width: number; height: number } | null = null;
      if (anchorEl) {
        const r = anchorEl.getBoundingClientRect();
        anchorRect = { x: r.left, y: r.top, width: r.width, height: r.height };
      }
      setEmojiPicker({
        anchor: anchorEl ?? null,
        anchorRect,
        client,
        roomId,
        onPick: async (emoji: string, mxcUrl?: string) => {
          if (!timeline) return;
          try {
            const reactionKey = mxcUrl ?? emoji;
            await toggleReaction(timeline, event, reactionKey);
          } catch (err) {
            toast.error(t('common.error', { error: getErrorMessage(err) }));
          }
        },
      });
    },
    [client, roomId, timeline, setEmojiPicker, toast, t]
  );

  const itemByEventId = useMemo(() => {
    const map = new Map<string, TimelineItem>();
    for (const item of items) map.set(item.eventId, item);
    return map;
  }, [items]);

  const renderMessage = (timelineItem: TimelineItem, opts: { index?: number } = {}) => {
    const eventId = timelineItem.eventId;
    const isActiveMatch =
      isSearching && activeItemIndex !== null && searchItems[activeItemIndex]?.eventId === eventId;
    const showUnreadDivider =
      !isSearching && !!firstUnreadEventId && itemContainsEvent(timelineItem, firstUnreadEventId);
    const isLive = liveIdsRef.current.has(timelineItem.event.id);
    const isFlashing = flashEventId !== null && itemContainsEvent(timelineItem, flashEventId);
    const memberSummary =
      !isSearching && timelineItem.event.memberGroup === timelineItem.event.id
        ? timelineItem.event.memberSummary
        : null;
    const memberGroupExpanded = expandedMemberGroups.has(timelineItem.event.id);

    const receiptUsers = receiptMap.get(eventId) ?? EMPTY_RECEIPTS;

    const animateIn = isLive && !timelineItem.isOwn;
    const itemClass = isActiveMatch ? css.searchMatchActive : animateIn ? css.msgLive : undefined;

    const messageProps = {
      event: timelineItem.event,
      roomId,
      timeline,
      isOwn: timelineItem.isOwn,
      senderId: timelineItem.senderId,
      senderName: timelineItem.senderName,
      senderAvatar: timelineItem.senderAvatar,
      personaAccountName: timelineItem.personaAccountName,
      isGrouped: isSearching ? false : timelineItem.isGrouped,
      variant: layout,
      isSystemMessage: timelineItem.isSystemMessage,
      isEdited: timelineItem.isEdited,
      isRedacted: timelineItem.isRedacted,
      isPinned: timelineItem.isPinned,
      canReply: timelineItem.canReply,
      canEdit: timelineItem.canEdit,
      canRedact: timelineItem.canRedact,
      canPin: timelineItem.canPin,
      canReact: timelineItem.canReact,
      isDecrypting: timelineItem.isDecrypting,
      isUndecryptable: timelineItem.isUndecryptable,
      isSending: timelineItem.isSending,
      isFailed: timelineItem.isFailed,
      sendError: timelineItem.sendError,
      optimisticBody: timelineItem.optimisticBody,
      galleryEvents: timelineItem.galleryEvents,
      client,
      searchQuery: isSearching ? search.query : '',
      receiptUsers,
      reactionVersion: timelineItem.reactionVersion,
      isFlashing,
      isHovered: hoveredEventId === eventId,
      onHover: handleHover,
      onReply: setReplyTo,
      onEdit: handleEdit,
      onDelete: handleDelete,
      onReport: handleReport,
      onReact: handleReact,
      onThreadClick: handleThreadClick,
      onJumpToEvent: handleJumpToEvent,
      onResend: handleResend,
      onCancel: handleCancel,
    } as ComponentProps<typeof Message>;

    return (
      <div
        key={timelineItem.event.id}
        data-event-id={eventId}
        {...(typeof opts.index === 'number' ? { 'data-message-item': String(opts.index) } : {})}
        className={itemClass}
      >
        <div
          className={css.dateSeparator}
          style={{ display: timelineItem.showDateSep || isSearching ? undefined : 'none' }}
        >
          {timelineItem.dateSepLabel}
        </div>
        {showUnreadDivider && (
          <UnreadDivider
            onDismiss={() => {
              clearUnreadDivider();
              handleDismissUnread();
            }}
            onPassed={clearUnreadDivider}
            onPosition={handleUnreadLine}
            label={t('timeline.unreadMessages')}
          />
        )}
        {memberSummary && !memberGroupExpanded ? (
          <MemberSummaryLine
            summary={memberSummary}
            client={client}
            roomId={roomId}
            onExpand={() => setMemberGroupExpanded(timelineItem.event.id, true)}
          />
        ) : (
          <>
            {memberSummary && (
              <MemberSummaryCollapse
                onCollapse={() => setMemberGroupExpanded(timelineItem.event.id, false)}
              />
            )}
            <DecryptionGate event={timelineItem.event}>
              {() => <Message {...messageProps} />}
            </DecryptionGate>
          </>
        )}
      </div>
    );
  };

  const eventRenderer = (item: number) => {
    const evt = getEventAtIndex(item);
    if (!evt) return null;
    const timelineItem = itemByEventId.get(entryEventId(evt));
    if (!timelineItem || timelineItem.event !== evt) return null;
    return renderMessage(timelineItem, { index: item });
  };

  // Scroll to the active search match.
  useEffect(() => {
    if (!isSearching || activeItemIndex === null) return;
    const activeId = searchItems[activeItemIndex]?.eventId;
    if (!activeId) return;
    const el = scrollRef.current?.querySelector(`[data-event-id="${activeId}"]`);
    el?.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
  }, [isSearching, activeItemIndex, searchItems]);

  useEffect(
    () => () => {
      if (atBottomDebounceRef.current !== null) {
        clearTimeout(atBottomDebounceRef.current);
        atBottomDebounceRef.current = null;
      }
    },
    []
  );

  if (isInvite) return null;

  return (
    <ImagePacksProvider client={client} roomId={roomId}>
      <TimelineEntriesContext.Provider value={entriesAtom}>
        <RoomMediaViewerProvider
          client={client}
          roomId={roomId}
          onJumpToEvent={handleJumpToEvent}
          onOpenAllMedia={openAllMedia}
          events={events}
          buildContext={buildContext}
          redactedIds={optimisticRedactedIds}
          canPaginateBack={canPaginateBack}
          canPaginateForward={!liveTimelineLinked}
          isPaginating={isPaginating}
          paginate={handlePaginate}
        >
          <div
            data-chat-pane="main"
            style={{ display: 'flex', height: '100%', overflow: 'hidden', position: 'relative' }}
          >
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                flex: 1,
                minWidth: 0,
                overflow: 'hidden',
                position: 'relative',
              }}
              {...(canSendMessage ? dropProps : {})}
            >
              {isDragging && (
                <div className={css.chatDropZone}>
                  <UploadIcon size={32} />
                  <span>
                    {isDm
                      ? t('timeline.dropToSendDm', { name: dmPartnerName ?? room?.name ?? '' })
                      : t('timeline.dropToUploadRoom', { name: room?.name ?? '' })}
                  </span>
                </div>
              )}

              {tombstoneReplacementRoomId && (
                <div className={css.tombstoneBanner}>
                  <span className={css.tombstoneBannerText}>{t('timeline.roomUpgraded')}</span>
                  {isInReplacement ? (
                    <button
                      type="button"
                      className={css.tombstoneBannerBtn}
                      onClick={handleOpenReplacement}
                    >
                      {t('timeline.viewNewRoom')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={css.tombstoneBannerBtn}
                      onClick={handleJoinReplacement}
                      disabled={joiningReplacement}
                    >
                      {joiningReplacement ? t('explore.joining') : t('common.join')}
                    </button>
                  )}
                </div>
              )}

              {!hideHeader && (
                <RoomHeader
                  client={client}
                  roomId={roomId}
                  onJumpToEvent={handleJumpToEvent}
                  onStartCall={handleStartCall}
                  callActive={callActiveInRoom}
                  othersInCall={othersInCall}
                  inCallElsewhere={inCallElsewhere}
                />
              )}

              {isSearching && filteredItems.length > 0 && (
                <div className={css.searchBanner} role="status">
                  {t('room.header.searchBanner', {
                    count: filteredItems.length,
                    query: search.query,
                  })}
                </div>
              )}

              <div className={css.unreadBarAnchor}>
                {showUnreadBar && (
                  <div className={css.unreadBar}>
                    <Tooltip content={t('timeline.jumpToUnread')} placement="bottom">
                      <button
                        type="button"
                        className={css.unreadBarJump}
                        onClick={() => void handleJumpToUnread()}
                      >
                        <ArrowUpIcon size={14} weight="bold" />
                        {unreadStart.count > 0
                          ? t(
                              unreadStart.more
                                ? 'timeline.newMessagesOver'
                                : 'timeline.newMessages',
                              {
                                count: unreadStart.count,
                              }
                            )
                          : t('timeline.unreadMessages')}
                      </button>
                    </Tooltip>
                    <Tooltip content={t('common.markRead')} placement="bottom">
                      <button
                        type="button"
                        className={css.unreadBarDismiss}
                        onClick={handleDismissUnread}
                        aria-label={t('common.markRead')}
                      >
                        <XIcon size={14} weight="bold" />
                      </button>
                    </Tooltip>
                  </div>
                )}
              </div>

              <div ref={scrollRef} className={css.timelineContainer}>
                <div ref={bodyRef} className={css.timelineBody}>
                  {!isSearching && !canPaginateBack && rangeAtStart && getItems().length > 0 && (
                    <div className={css.timelineIntro}>
                      {predecessorRoomId && (
                        <div className={css.predecessorNotice}>
                          <span>{t('timeline.roomUpgradedFrom')}</span>
                          <button
                            type="button"
                            className={css.predecessorNoticeBtn}
                            onClick={handleOpenPredecessor}
                          >
                            {t('timeline.viewOldRoom')}
                          </button>
                        </div>
                      )}
                      <div className={css.timelineStart}>
                        <div className={css.timelineStartIcon}>
                          <ChatTeardropTextIcon size={20} weight="duotone" />
                        </div>
                        <span className={css.timelineStartTitle}>
                          {isDm && dmPartnerName
                            ? t('timeline.startOfDm', { name: dmPartnerName })
                            : t('timeline.startOfConversation')}
                        </span>
                      </div>
                    </div>
                  )}

                  {!isSearching && (canPaginateBack || !rangeAtStart) && (
                    <div ref={observeBackAnchor} className={css.timelinePlaceholder}>
                      <SkeletonRow width1="55%" width2="35%" />
                      <SkeletonRow width1="70%" width2="50%" />
                      <SkeletonRow width1="45%" width2="60%" />
                    </div>
                  )}

                  <AudioPlaybacksContext.Provider value={audioPlaybacks}>
                    {isSearching
                      ? filteredItems.map((timelineItem) => renderMessage(timelineItem))
                      : getItems().map(eventRenderer)}
                  </AudioPlaybacksContext.Provider>

                  {!isSearching && (!liveTimelineLinked || !rangeAtEnd) && (
                    <div ref={observeFrontAnchor} className={css.timelinePlaceholder}>
                      <SkeletonRow width1="55%" width2="35%" />
                      <SkeletonRow width1="70%" width2="50%" />
                      <SkeletonRow width1="45%" width2="60%" />
                    </div>
                  )}

                  <span ref={atBottomAnchorRef} />
                </div>
              </div>

              {isSearching && filteredItems.length === 0 && (
                <div className={css.searchEmpty}>
                  {t('room.header.searchEmpty', { query: search.query })}
                </div>
              )}

              <div className={css.scrollToBottomAnchor}>
                {showScrollBtn && (
                  <Tooltip content={t('timeline.jumpToLatest')} placement="left">
                    <button
                      type="button"
                      className={css.scrollToBottomBtn}
                      onClick={handleJumpToLatest}
                      aria-label={t('timeline.jumpToLatest')}
                    >
                      <CaretDownIcon size={20} />
                    </button>
                  </Tooltip>
                )}
              </div>

              {!isSearching && !canSendMessage && <ComposerBlocked />}
              {!isSearching && canSendMessage && (
                <Composer
                  client={client}
                  roomId={roomId}
                  timeline={sendTimeline}
                  replyTo={replyTo}
                  onClearReply={() => setReplyTo(null)}
                  droppedFile={droppedFile}
                  onDroppedFileConsumed={clearDroppedFile}
                />
              )}
            </div>
          </div>
        </RoomMediaViewerProvider>
      </TimelineEntriesContext.Provider>
    </ImagePacksProvider>
  );
}

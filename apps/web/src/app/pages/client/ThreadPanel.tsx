import { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { useQueryClient } from '@tanstack/react-query';
import type { TimelineEntry, WizardClient } from '@wizardchat/core';
import {
  CaretDownIcon,
  XIcon,
  ArrowsInSimpleIcon,
  ArrowsOutSimpleIcon,
  UploadIcon,
  ChatDotsIcon,
} from '@phosphor-icons/react';
import { ArrowLeftIcon } from '@/app/components/icons/directional';
import { Tooltip } from '@/app/components/Tooltip';
import { formatUserId } from '@/util/matrix';
import { useToast } from '@/app/hooks/useToast';
import { scrollBehavior } from '@/app/hooks/useReducedMotion';
import { useConfirm } from '@/app/hooks/useConfirm';
import { scrollToBottom } from '@/util/dom';
import { getErrorMessage } from '@/util/error';
import { useMembers, useTimeline } from '@/app/data';
import { useCanSendMessage } from '@/app/hooks/useCanSendState';
import { Composer, ComposerBlocked } from '@/app/features/timeline';
import { Message } from '@/app/features/timeline/message/Message';
import {
  threadLastSeenAtom,
  editMessageAtom,
  emojiPickerAtom,
  messageLayoutAtom,
  sendReadReceiptsAtom,
  reportMessageAtom,
  userProfileAtom,
  threadPanelWidthAtom,
  sidePanelsCoverAtom,
  threadPanelExpandedAtom,
  THREAD_PANEL_WIDTH_MIN,
  THREAD_PANEL_WIDTH_MAX,
  THREAD_PANEL_WIDTH_DEFAULT,
} from '@/app/store/atoms';
import type { ReceiptUser } from '@/app/hooks/useRoomReceipts';
import { PanelResizer } from '@/app/components/PanelResizer/PanelResizer';
import { buildItems, useBuildContext } from '@/app/hooks/useTimeline';
import type { TimelineItem } from '@/app/hooks/useTimeline';
import { useMessageHover } from '@/app/features/timeline/useMessageHover';
import {
  editStateFor,
  findPublishedEntry,
  publishTimelineEntries,
} from '@/app/features/timeline/message/editNavigation';
import { entryEventId } from '@/app/features/timeline/message/entry';
import { ImagePacksProvider } from '@/app/hooks/useImagePacks';
import { useFileDrop } from '@/app/features/timeline/useFileDrop';
import { SkeletonRow } from '@/app/features/timeline/SkeletonRow';
import {
  chatDropZone,
  scrollToBottomAnchor,
  scrollToBottomBtn,
} from '@/app/features/timeline/Timeline.css';
import * as css from './ThreadPanel.css';
import { useUsernameColor } from '@/app/hooks/useUsernameColor';

const WINDOW = 40;
const LOAD_OLDER_MARGIN = 400;
const MAX_EMPTY_REFILLS = 5;
const FLASH_MS = 1600;
const JUMP_BUTTON_PX = 100;
const JUMP_BUTTON_DELAY_MS = 1000;

type EventEntry = Extract<TimelineEntry, { kind: 'event' }>;

const itemKeyOf = (item: TimelineItem) => item.event.eventId ?? item.event.itemKey;

interface ThreadPanelProps {
  client: WizardClient;
  roomId: string;
  rootEventId: string;
  className?: string;
  onJumpToRoomEvent: (eventId: string) => void;
  onClose?: () => void;
  onBack?: () => void;
  /** Shown as a forum post in place of the room's timeline */
  fillsRoom?: boolean;
}

export function ThreadPanel({
  client,
  roomId,
  rootEventId,
  className,
  onJumpToRoomEvent,
  onClose,
  onBack,
  fillsRoom = false,
}: ThreadPanelProps) {
  const { t, i18n } = useTranslation();
  const [droppedFile, setDroppedFile] = useState<File[] | null>(null);
  const clearDroppedFile = useCallback(() => setDroppedFile(null), []);
  const { isDragging, dropProps } = useFileDrop(setDroppedFile);
  const canSendMessage = useCanSendMessage(roomId);
  const toast = useToast();
  const sendReadReceipts = useAtomValue(sendReadReceiptsAtom);
  const confirmDialog = useConfirm();
  const [, setEditMessage] = useAtom(editMessageAtom);
  const [, setEmojiPicker] = useAtom(emojiPickerAtom);

  const [hoveredEventId, handleHover] = useMessageHover();
  const [replyTo, setReplyTo] = useState<EventEntry | null>(null);
  const rootId = rootEventId;
  const setThreadLastSeen = useSetAtom(threadLastSeenAtom);
  const setReport = useSetAtom(reportMessageAtom);
  const setProfile = useSetAtom(userProfileAtom);
  const colorFor = useUsernameColor(roomId);
  const [threadPanelWidth, setThreadPanelWidth] = useAtom(threadPanelWidthAtom);
  const [panelExpanded, setExpanded] = useAtom(threadPanelExpandedAtom);
  const covers = useAtomValue(sidePanelsCoverAtom);
  const expanded = fillsRoom || covers || panelExpanded;

  const { entries, atStart, loading, loadOlder, timeline } = useTimeline(client, roomId, {
    type: 'thread',
    rootEventId,
  });
  useEffect(() => publishTimelineEntries(roomId, rootId, entries), [roomId, rootId, entries]);
  const { data: members } = useMembers(roomId);
  const layout = useAtomValue(messageLayoutAtom);
  const [firstShown, setFirstShown] = useState<string | null>(null);

  useEffect(() => {
    setReplyTo(null);
    setFirstShown(null);
  }, [roomId, rootEventId]);

  const rootMissing =
    !atStart && !entries.some((entry) => entry.kind === 'event' && entryEventId(entry) === rootId);
  // A thread's first messages can take seconds: the room's timeline lends the root until then,
  // a forum has none on screen and loads it by itself
  const { entries: aroundRoot } = useTimeline(
    client,
    roomId,
    { type: 'event', eventId: rootId },
    fillsRoom && rootMissing
  );
  const borrowedRoot = useMemo(() => {
    if (!rootMissing) return null;
    const own = aroundRoot.find(
      (entry): entry is EventEntry => entry.kind === 'event' && entryEventId(entry) === rootId
    );
    return own ?? findPublishedEntry(roomId, rootId);
  }, [rootMissing, aroundRoot, roomId, rootId]);
  const loaded =
    entries.length > 0 ||
    borrowedRoot !== null ||
    atStart ||
    (!fillsRoom && timeline !== null && !loading);

  const buildContext = useBuildContext(client, roomId);
  const allItems = useMemo<TimelineItem[]>(
    () =>
      buildItems(
        borrowedRoot ? [borrowedRoot, ...entries] : entries,
        buildContext,
        t,
        i18n.language
      ),
    [borrowedRoot, entries, buildContext, t, i18n.language]
  );
  const rootFirst = allItems[0]?.event.eventId === rootId;
  const minStart = rootFirst ? 1 : 0;
  const pinnedStart = firstShown
    ? allItems.findIndex((item) => itemKeyOf(item) === firstShown)
    : -1;
  const start = pinnedStart >= 0 ? pinnedStart : Math.max(allItems.length - WINDOW, minStart);
  const hiddenOlder = start - minStart;
  const items = useMemo(
    () => (rootFirst ? [allItems[0], ...allItems.slice(start)] : allItems.slice(start)),
    [allItems, rootFirst, start]
  );
  useEffect(() => {
    if (firstShown === null && allItems[start]) setFirstShown(itemKeyOf(allItems[start]));
  }, [firstShown, allItems, start]);
  const rootItem = allItems.find((item) => item.event.eventId === rootId);
  const title = rootItem?.event.threadTitle;
  const loadedReplies = allItems.filter((item) => item !== rootItem && !item.isRedacted).length;
  const replyCount = Math.max(loadedReplies, rootItem?.event.thread?.replies ?? 0);
  const olderMissing = hiddenOlder > 0 || !atStart;

  const queryClient = useQueryClient();
  const markRead = useCallback(
    (entry: EventEntry) => {
      setThreadLastSeen((prev) => ({ ...prev, [rootId]: String(entry.timestamp) }));
      timeline
        ?.markAsRead(!sendReadReceipts)
        .then(() => queryClient.invalidateQueries({ queryKey: ['threadUnreads', roomId] }))
        .catch(() => {});
    },
    [timeline, rootId, sendReadReceipts, setThreadLastSeen, queryClient, roomId]
  );

  const stickToBottomRef = useRef(true);
  const [scrolledUp, setScrolledUp] = useState(false);
  const [showJumpButton, setShowJumpButton] = useState(false);
  useEffect(() => {
    if (!scrolledUp) return;
    const timer = setTimeout(() => setShowJumpButton(true), JUMP_BUTTON_DELAY_MS);
    return () => {
      clearTimeout(timer);
      setShowJumpButton(false);
    };
  }, [scrolledUp]);
  const markReadIfAtBottom = useCallback(() => {
    const lastItem = items[items.length - 1];
    if (lastItem && stickToBottomRef.current && document.hasFocus()) markRead(lastItem.event);
  }, [items, markRead]);

  useEffect(() => {
    markReadIfAtBottom();
    window.addEventListener('focus', markReadIfAtBottom);
    return () => window.removeEventListener('focus', markReadIfAtBottom);
  }, [markReadIfAtBottom]);

  const memberById = useMemo(() => new Map((members ?? []).map((m) => [m.userId, m])), [members]);

  const starter =
    !olderMissing && items[0]?.event.eventId === rootId
      ? items.find((item) => item.event.eventId !== rootId)
      : undefined;
  const starterName = starter
    ? (memberById.get(starter.senderId)?.displayName ?? starter.senderName)
    : null;

  const receiptUsersOf = useCallback(
    (entry: EventEntry): ReceiptUser[] =>
      entry.readBy
        .filter((r) => r.userId !== client.userId())
        .map((r) => {
          const member = memberById.get(r.userId);
          return {
            userId: r.userId,
            displayName: member?.displayName ?? formatUserId(r.userId),
            avatarUrl: member?.avatarUrl ?? null,
            ts: r.timestamp ?? 0,
          };
        }),
    [client, memberById]
  );

  const handleEdit = useCallback(
    (event: EventEntry) => {
      if (event.sendState === 'failed') {
        toast.info(t('timeline.editNotSent'));
        return;
      }
      setEditMessage(editStateFor(event, roomId, rootId || null));
    },
    [roomId, rootId, setEditMessage, toast, t]
  );

  const handleDelete = useCallback(
    (event: EventEntry) => {
      confirmDialog({
        title: t('timeline.deleteMessage'),
        message: t('timeline.deleteMessageConfirm'),
        danger: true,
      }).then(async (ok) => {
        if (!ok || !timeline) return;
        try {
          await timeline.redact(event.itemKey);
        } catch (err) {
          toast.error(t('common.error', { error: getErrorMessage(err) }));
        }
      });
    },
    [timeline, confirmDialog, toast, t]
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
        toast.error(t('common.error', { error: getErrorMessage(err) }));
      });
    },
    [timeline, toast, t]
  );

  const handleCancel = useCallback(
    (event: EventEntry) => {
      timeline?.redact(event.itemKey).catch((err) => {
        console.error('[ThreadPanel] cancelling the send failed', err);
      });
    },
    [timeline]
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
          try {
            const reactionKey = mxcUrl ?? emoji;
            await timeline?.toggleReaction(event.itemKey, reactionKey);
          } catch (err) {
            toast.error(t('common.error', { error: getErrorMessage(err) }));
          }
        },
      });
    },
    [client, roomId, timeline, setEmojiPicker, toast, t]
  );

  const replyListRef = useRef<HTMLDivElement>(null);
  const keepFromBottomRef = useRef<number | null>(null);
  const emptyRefillsRef = useRef({ length: 0, count: 0 });
  const [jump, setJump] = useState<{ eventId: string; smooth: boolean } | null>(null);
  const [flashEventId, setFlashEventId] = useState<string | null>(null);
  const heldAtRootRef = useRef(false);

  const showOlder = useCallback(() => {
    const el = replyListRef.current;
    if (!el || jump || flashEventId) return;
    if (hiddenOlder === 0 && (atStart || loading)) return;
    if (hiddenOlder > 0) {
      keepFromBottomRef.current = el.scrollHeight - el.scrollTop;
      setFirstShown(itemKeyOf(allItems[Math.max(start - WINDOW, minStart)]));
    }
    if (hiddenOlder < WINDOW && !atStart && !loading) void loadOlder();
  }, [jump, flashEventId, hiddenOlder, atStart, loading, loadOlder, allItems, start, minStart]);

  useEffect(() => {
    stickToBottomRef.current = true;
    setScrolledUp(false);
    keepFromBottomRef.current = null;
    emptyRefillsRef.current = { length: 0, count: 0 };
    heldAtRootRef.current = false;
    setJump(null);
    setFlashEventId(null);
  }, [roomId, rootEventId]);

  useLayoutEffect(() => {
    const el = replyListRef.current;
    if (!el) return;
    if (keepFromBottomRef.current !== null) {
      el.scrollTop = el.scrollHeight - keepFromBottomRef.current;
      keepFromBottomRef.current = null;
    } else if (stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [items, loaded]);

  const timelineRef = useRef(timeline);
  timelineRef.current = timeline;
  const handleJumpToEvent = useCallback(
    async (eventId: string) => {
      if (allItems.some((item) => item.event.eventId === eventId)) {
        setJump({ eventId, smooth: true });
        return;
      }
      if (!timeline) return;
      const inThread = await timeline.showEvent(eventId).catch(() => null);
      if (timelineRef.current !== timeline) return;
      if (inThread) {
        setJump({ eventId, smooth: false });
      } else if (inThread === false) {
        setExpanded(false);
        onJumpToRoomEvent(eventId);
      } else {
        toast.error(t('timeline.messageNotFound'));
      }
    },
    [allItems, timeline, setExpanded, onJumpToRoomEvent, toast, t]
  );

  useLayoutEffect(() => {
    if (!jump) return;
    const index = allItems.findIndex((item) => item.event.eventId === jump.eventId);
    if (index < 0) return;
    if (index >= minStart && index < start) {
      setFirstShown(itemKeyOf(allItems[Math.max(index - WINDOW / 2, minStart)]));
      setJump({ ...jump, smooth: false });
      return;
    }
    stickToBottomRef.current = false;
    heldAtRootRef.current = jump.eventId === rootId;
    replyListRef.current
      ?.querySelector(`[data-event-id="${CSS.escape(jump.eventId)}"]`)
      ?.scrollIntoView({ behavior: jump.smooth ? scrollBehavior() : 'instant', block: 'center' });
    setFlashEventId(jump.eventId);
    setJump(null);
  }, [jump, allItems, minStart, start, rootId]);

  useEffect(() => {
    if (!flashEventId) return;
    const timer = setTimeout(() => setFlashEventId(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flashEventId]);

  useEffect(() => {
    const el = replyListRef.current;
    if (!el || !loaded || loading || !olderMissing || heldAtRootRef.current) return;
    const refills = emptyRefillsRef.current;
    refills.count = allItems.length > refills.length ? 0 : refills.count + 1;
    refills.length = allItems.length;
    if (refills.count > MAX_EMPTY_REFILLS) return;
    if (el.scrollTop < LOAD_OLDER_MARGIN) showOlder();
  }, [loaded, loading, olderMissing, allItems.length, showOlder]);

  const onReplyListScroll = useCallback(() => {
    const el = replyListRef.current;
    if (!el) return;
    const wasAtBottom = stickToBottomRef.current;
    const fromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = fromBottom < 40;
    setScrolledUp(fromBottom > JUMP_BUTTON_PX);
    if (!wasAtBottom) markReadIfAtBottom();
    if (flashEventId) return;
    heldAtRootRef.current = false;
    if (el.scrollTop < LOAD_OLDER_MARGIN) {
      emptyRefillsRef.current.count = 0;
      showOlder();
    }
  }, [flashEventId, showOlder, markReadIfAtBottom]);

  const composerClass = expanded ? css.threadComposerExpanded : css.threadComposerBg;

  return (
    <aside
      data-chat-pane="thread"
      className={`${css.threadPanel}${className ? ` ${className}` : ''}${expanded ? ` ${css.threadPanelExpanded}` : ''}`}
      aria-label={t('timeline.threadPanel')}
      style={!expanded ? { width: `${threadPanelWidth}px` } : undefined}
      {...(canSendMessage ? dropProps : {})}
    >
      {isDragging && (
        <div className={chatDropZone}>
          <UploadIcon size={32} />
          <span>{t('timeline.dropToUploadThread')}</span>
        </div>
      )}
      {!expanded && (
        <PanelResizer
          width={threadPanelWidth}
          onWidthChange={setThreadPanelWidth}
          defaultWidth={THREAD_PANEL_WIDTH_DEFAULT}
          min={THREAD_PANEL_WIDTH_MIN}
          max={THREAD_PANEL_WIDTH_MAX}
          onSnap={() => setExpanded(true)}
        />
      )}
      <div className={css.threadPanelHeader}>
        {onBack ? (
          <button
            type="button"
            className={css.threadPanelBack}
            onClick={onBack}
            aria-label={t('common.back')}
          >
            <ArrowLeftIcon size={16} />
          </button>
        ) : null}
        <h2 className={css.threadPanelTitle}>{title || t('timeline.threadPanel')}</h2>
        <span className={css.threadPanelDivider} />
        <span className={css.threadPanelReplies}>
          {t('timeline.threadReplies', { count: replyCount })}
        </span>
        {!fillsRoom && (
          <>
            {!covers && (
              <Tooltip content={expanded ? t('common.collapse') : t('common.expand')}>
                <button
                  type="button"
                  className={css.threadPanelClose}
                  onClick={() => setExpanded((prev) => !prev)}
                  aria-label={expanded ? t('common.collapse') : t('common.expand')}
                >
                  {expanded ? <ArrowsInSimpleIcon size={16} /> : <ArrowsOutSimpleIcon size={16} />}
                </button>
              </Tooltip>
            )}

            <Tooltip content={t('common.close')}>
              <button
                type="button"
                className={css.threadPanelClose}
                onClick={onClose}
                aria-label={t('common.close')}
              >
                <XIcon size={16} />
              </button>
            </Tooltip>
          </>
        )}
      </div>

      {!loaded ? (
        <div className={css.threadLoading} aria-busy="true" aria-label={t('common.loading')}>
          <SkeletonRow width1="45%" width2="65%" />
          <SkeletonRow width1="60%" width2="35%" />
          <SkeletonRow width1="40%" width2="55%" />
        </div>
      ) : (
        <ImagePacksProvider client={client} roomId={roomId}>
          <div
            ref={replyListRef}
            className={expanded ? css.threadReplyListExpanded : css.threadReplyList}
            onScroll={onReplyListScroll}
          >
            {!fillsRoom && starter && starterName && (
              <div className={css.threadStartedBy}>
                <ChatDotsIcon size={16} />
                <span>
                  <Trans
                    i18nKey="timeline.threadStartedBy"
                    values={{ name: starterName }}
                    components={{
                      name: (
                        <button
                          type="button"
                          className={css.threadStartedByName}
                          style={{ color: colorFor(starter.senderId) }}
                          onClick={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            setProfile({
                              userId: starter.senderId,
                              roomId,
                              anchorRect: {
                                top: rect.top,
                                left: rect.left,
                                width: rect.width,
                                height: rect.height,
                              },
                            });
                          }}
                        />
                      ),
                    }}
                  />
                </span>
              </div>
            )}
            {olderMissing && !rootFirst && <SkeletonRow width1="45%" width2="65%" />}
            {items.map((item) => {
              const eventId = item.event.eventId ?? item.event.itemKey;
              return (
                <div key={eventId} data-event-id={eventId}>
                  {item.showDateSep && <div className={css.dateSeparator}>{item.dateSepLabel}</div>}
                  {olderMissing && rootFirst && item === items[1] && (
                    <SkeletonRow width1="45%" width2="65%" />
                  )}
                  <Message
                    roomId={roomId}
                    threadId={rootId}
                    timeline={timeline}
                    event={item.event}
                    isOwn={item.isOwn}
                    senderId={item.senderId}
                    senderName={item.senderName}
                    senderAvatar={item.senderAvatar}
                    isGrouped={item.isGrouped}
                    variant={layout}
                    isSystemMessage={item.isSystemMessage}
                    isEdited={item.isEdited}
                    isRedacted={item.isRedacted}
                    isPinned={item.isPinned}
                    canReply={item.canReply}
                    canEdit={item.canEdit}
                    canRedact={item.canRedact}
                    canPin={item.canPin}
                    canReact={item.canReact}
                    isDecrypting={item.isDecrypting}
                    isUndecryptable={item.isUndecryptable}
                    isSending={item.isSending}
                    isFailed={item.isFailed}
                    sendError={item.sendError}
                    client={client}
                    receiptUsers={receiptUsersOf(item.event)}
                    onReply={setReplyTo}
                    onEdit={handleEdit}
                    onDelete={handleDelete}
                    onReport={handleReport}
                    onReact={handleReact}
                    onResend={handleResend}
                    onCancel={handleCancel}
                    hideThreadBadge
                    isFlashing={flashEventId === eventId}
                    onJumpToEvent={handleJumpToEvent}
                    isHovered={hoveredEventId === eventId}
                    onHover={handleHover}
                  />
                </div>
              );
            })}
            {replyCount === 0 && <div className={css.threadEmpty}>{t('timeline.threadEmpty')}</div>}
          </div>
          <div className={scrollToBottomAnchor}>
            {showJumpButton && (
              <Tooltip content={t('timeline.jumpToLatest')} placement="left">
                <button
                  type="button"
                  className={scrollToBottomBtn}
                  onClick={() => {
                    if (replyListRef.current) scrollToBottom(replyListRef.current, 'instant');
                  }}
                  aria-label={t('timeline.jumpToLatest')}
                >
                  <CaretDownIcon size={20} />
                </button>
              </Tooltip>
            )}
          </div>
        </ImagePacksProvider>
      )}

      {canSendMessage ? (
        <Composer
          client={client}
          roomId={roomId}
          threadId={rootId}
          replyTo={replyTo}
          onClearReply={() => setReplyTo(null)}
          className={composerClass}
          onSent={() => {}}
          droppedFile={droppedFile}
          onDroppedFileConsumed={clearDroppedFile}
        />
      ) : (
        <ComposerBlocked className={composerClass} />
      )}
    </aside>
  );
}

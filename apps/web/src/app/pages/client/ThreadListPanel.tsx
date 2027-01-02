import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAtom, useAtomValue } from 'jotai';
import type { ThreadInfo, ThreadPage, WizardClient } from '@wizardchat/core';
import { prefetchThreadOnHover } from '@/app/features/timeline/prefetchThread';
import { sendReadReceiptsAtom } from '@/app/store/atoms/settings';
import {
  ChatDotsIcon,
  XIcon,
  PlusIcon,
  MagnifyingGlassIcon,
  FunnelSimpleIcon,
  SortAscendingIcon,
  RowsIcon,
  SquaresFourIcon,
  EnvelopeSimpleOpenIcon,
  ArrowsInSimpleIcon,
  ArrowsOutSimpleIcon,
  SmileyIcon,
} from '@phosphor-icons/react';
import { Avatar } from '@/app/components/Avatar';
import { Tooltip } from '@/app/components/Tooltip';
import { Button, IconButton } from '@/app/components/Button';
import { Input } from '@/app/components/Input';
import { Select } from '@/app/components/Select';
import { SkeletonRow } from '@/app/features/timeline/SkeletonRow';
import { formatUserId } from '@/util/matrix';
import { computeRoomPermissions } from '@/app/features/timeline/message/permissions';
import { useMembers, useRoom, useRoomDetails, useRoomSettings } from '@/app/data';
import {
  threadFilterAtom,
  threadLastSeenAtom,
  threadSearchAtom,
  threadSortAtom,
  threadViewAtom,
  threadPanelWidthAtom,
  sidePanelsCoverAtom,
  threadPanelExpandedAtom,
  THREAD_PANEL_WIDTH_MIN,
  THREAD_PANEL_WIDTH_MAX,
  THREAD_PANEL_WIDTH_DEFAULT,
} from '@/app/store/atoms';
import { PanelResizer } from '@/app/components/PanelResizer/PanelResizer';
import { ThreadReactions, useThreadReact } from './ThreadReactions';
import * as css from './ThreadListPanel.css';
import { SidePanelBack } from './SidePanel';
import * as panelCss from './SidePanel.css';
import type { ContextMenuItem } from '@/app/features/contextMenu/contextMenuAtom';
import { anchorFromElement, isMenuOpenKey, useContextMenu } from '@/app/hooks/useContextMenu';
import { ImagePacksProvider } from '@/app/hooks/useImagePacks';
import { useUsernameColor } from '@/app/hooks/useUsernameColor';
import { useCanSendMessage } from '@/app/hooks/useCanSendState';
import { useQueryClient } from '@tanstack/react-query';
import { useThreadUnreads } from '@/app/hooks/useHasUnreadThreads';
import { personaAvatar, personaColorId } from '@/app/features/timeline/message/entry';

const MAX_FILL_PAGES = 20;
const MAX_KNOWN_ROOMS = 20;

interface KnownThreads {
  threads: ThreadInfo[];
  next: string | null;
}

const knownThreads = new WeakMap<WizardClient, Map<string, KnownThreads>>();

function rememberThreads(client: WizardClient, key: string, known: KnownThreads) {
  const rooms = knownThreads.get(client) ?? new Map<string, KnownThreads>();
  knownThreads.set(client, rooms);
  rooms.delete(key);
  rooms.set(key, known);
  for (const oldest of rooms.keys()) {
    if (rooms.size <= MAX_KNOWN_ROOMS) break;
    rooms.delete(oldest);
  }
}

interface ThreadListPanelProps {
  client: WizardClient;
  roomId: string;
  className?: string;
  onSelectThread: (rootEventId: string) => void;
  onBack?: () => void;
  onClose?: () => void;
  forum?: ForumOptions;
}

interface ForumOptions {
  /** The list is on screen, with no post open over it */
  active: boolean;
  /** When the first post sent since the last visit was sent */
  newSince: number | null;
  onNewPost: () => void;
}

/** Newer pages win, unless the server left the replies out */
function mergedPosts(fresh: ThreadInfo[], known: ThreadInfo[]): ThreadInfo[] {
  const byId = new Map(known.map((th) => [th.rootEventId, th]));
  for (const th of fresh) {
    const old = byId.get(th.rootEventId);
    if (!old || th.replies > 0 || old.replies === 0) byId.set(th.rootEventId, th);
  }
  return [...byId.values()];
}

/** Drops the posts without replies that a reloaded first page should have had: deleted ones */
function withoutDeleted(known: ThreadInfo[], fresh: ThreadInfo[]): ThreadInfo[] {
  const ids = new Set(fresh.map((th) => th.rootEventId));
  const backTo = Math.min(...fresh.filter((th) => th.replies === 0).map((th) => th.timestamp));
  return known.filter((th) => th.replies > 0 || th.timestamp < backTo || ids.has(th.rootEventId));
}

function latestTs(th: ThreadInfo): number {
  return th.latestTimestamp ?? th.timestamp;
}

/** Threads a reloaded first page should have had but lacks were deleted */
function olderThreads(known: ThreadInfo[], page: ThreadPage): ThreadInfo[] {
  if (!page.next) return [];
  const fresh = new Set(page.threads.map((th) => th.rootEventId));
  const backTo = Math.min(...page.threads.map(latestTs));
  return known.filter((th) => !fresh.has(th.rootEventId) && latestTs(th) <= backTo);
}

function relativeTime(ts: number, locale: string): string {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  if (hours < 24) return `${hours}h`;
  if (days < 7) return `${days}d`;
  return new Date(ts).toLocaleDateString(locale);
}

export function ThreadListPanel({
  client,
  roomId,
  className,
  onSelectThread,
  onBack,
  onClose,
  forum,
}: ThreadListPanelProps) {
  const { t, i18n } = useTranslation();
  const colorFor = useUsernameColor(roomId);
  const [filter, setFilter] = useAtom(threadFilterAtom);
  const [sort, setSort] = useAtom(threadSortAtom);
  const [view, setView] = useAtom(threadViewAtom);
  const [savedSearch, setSavedSearch] = useAtom(threadSearchAtom);
  const query = savedSearch?.roomId === roomId ? savedSearch.query : '';
  const { openContextMenu, openContextMenuAt } = useContextMenu();
  const [threadLastSeen, setThreadLastSeen] = useAtom(threadLastSeenAtom);
  const [threadPanelWidth, setThreadPanelWidth] = useAtom(threadPanelWidthAtom);
  const [panelExpanded, setExpanded] = useAtom(threadPanelExpandedAtom);
  const isForum = !!forum;
  const active = forum?.active ?? true;
  const covers = useAtomValue(sidePanelsCoverAtom);
  const expanded = isForum || covers || panelExpanded;
  const [seenPosts, setSeenPosts] = useState<ReadonlySet<string>>(new Set());
  const knownKey = `${isForum}|${roomId}`;
  const [known] = useState(() => knownThreads.get(client)?.get(knownKey));
  const [allThreads, setAllThreads] = useState<ThreadInfo[]>(known?.threads ?? []);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(known ? 'ready' : 'loading');
  const [retryTick, setRetryTick] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const fillPagesRef = useRef(0);
  const nextRef = useRef<string | null>(known?.next ?? null);
  const paginatingRef = useRef(false);
  const { data: members } = useMembers(roomId);
  const lastActivity = useRoom(roomId)?.lastActivity;

  const memberById = useMemo(() => new Map((members ?? []).map((m) => [m.userId, m])), [members]);

  const threadUnreads = useThreadUnreads(roomId);
  const queryClient = useQueryClient();
  const hasAnyUnread = allThreads.some((th) => threadUnreads.has(th.rootEventId));

  const fetchPage = useCallback(
    (from: string | null) =>
      isForum ? client.forumPosts(roomId, from) : client.threads(roomId, false, from),
    [client, roomId, isForum]
  );

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const load = async () => {
      try {
        const page = await fetchPage(null);
        if (cancelled) return;
        setAllThreads((prev) => {
          if (prev.length === 0) {
            nextRef.current = page.next;
            return page.threads;
          }
          if (isForum) return mergedPosts(page.threads, withoutDeleted(prev, page.threads));
          return [...page.threads, ...olderThreads(prev, page)];
        });
        setStatus('ready');
      } catch (err) {
        console.error('[ThreadListPanel] failed to fetch thread list', err);
        if (!cancelled) setStatus((prev) => (prev === 'ready' ? prev : 'error'));
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [fetchPage, isForum, active, lastActivity, retryTick]);

  useEffect(() => {
    if (status === 'ready')
      rememberThreads(client, knownKey, { threads: allThreads, next: nextRef.current });
  }, [client, knownKey, status, allThreads]);

  const loadMore = useCallback(async () => {
    const from = nextRef.current;
    if (!from || paginatingRef.current) return;
    paginatingRef.current = true;
    setLoadingMore(true);
    try {
      const page = await fetchPage(from);
      nextRef.current = page.next;
      setAllThreads((prev) => {
        if (isForum) return mergedPosts(page.threads, prev);
        const known = new Set(prev.map((th) => th.rootEventId));
        return [...prev, ...page.threads.filter((th) => !known.has(th.rootEventId))];
      });
    } catch (err) {
      console.error('[ThreadListPanel] failed to paginate thread list', err);
    } finally {
      paginatingRef.current = false;
      setLoadingMore(false);
    }
  }, [fetchPage, isForum]);

  const nameOf = useCallback(
    (userId: string, persona?: ThreadInfo['persona']) =>
      persona?.displayName ?? memberById.get(userId)?.displayName ?? formatUserId(userId),
    [memberById]
  );

  const details = useRoomDetails(roomId);
  const { data: settings } = useRoomSettings(roomId);
  const { pick: pickReaction } = useThreadReact(client, roomId);
  const { canReact } = computeRoomPermissions(details, settings, client.userId() ?? '');

  const search = expanded ? query.trim().toLocaleLowerCase() : '';
  const threads = useMemo(() => {
    const words = search.split(/\s+/).filter(Boolean);
    const sortTs = sort === 'newest' ? (th: ThreadInfo) => th.timestamp : latestTs;
    return allThreads
      .filter((th) => {
        if (filter === 'my' && !th.participated) return false;
        if (words.length === 0) return true;
        const text = [th.title, th.body, nameOf(th.sender, th.persona), th.latestBody ?? '']
          .join('\n')
          .toLocaleLowerCase();
        return words.every((word) => text.includes(word));
      })
      .sort((a, b) => sortTs(b) - sortTs(a));
  }, [allThreads, filter, search, sort, nameOf]);

  useEffect(() => {
    fillPagesRef.current = 0;
  }, [filter, search]);

  useEffect(() => {
    const el = bodyRef.current;
    if (!el || status !== 'ready' || loadingMore || !nextRef.current) return;
    if (el.scrollHeight > el.clientHeight || fillPagesRef.current >= MAX_FILL_PAGES) return;
    fillPagesRef.current += 1;
    void loadMore();
  }, [allThreads, threads, status, loadingMore, expanded, view, loadMore]);

  const filterOptions = [
    { value: 'all', label: t('timeline.threadsAll') },
    { value: 'my', label: t('timeline.threadsMy') },
  ] as const;
  const sortOptions = [
    { value: 'activity', label: t('nav.sortActivity') },
    { value: 'newest', label: t('timeline.threadsSortNewest') },
  ] as const;

  const openChoices = <T extends string>(
    el: HTMLElement,
    options: readonly { value: T; label: string }[],
    current: T,
    onPick: (value: T) => void
  ) =>
    openContextMenuAt(
      options.map(({ value, label }) => ({
        label,
        checked: current === value,
        onClick: () => onPick(value),
      })),
      anchorFromElement(el),
      el
    );

  const canPost = useCanSendMessage(roomId);
  const searchLabel = t('timeline.threadsSearch');
  const myUserId = client.userId();
  const isNewPost = (th: ThreadInfo) =>
    !!forum?.newSince &&
    th.timestamp >= forum.newSince &&
    th.sender !== myUserId &&
    !seenPosts.has(th.rootEventId);
  const selectThread = (rootEventId: string) => {
    if (isForum) setSeenPosts((prev) => new Set(prev).add(rootEventId));
    onSelectThread(rootEventId);
  };

  const viewToggleLabel =
    view === 'grid' ? t('timeline.threadsListView') : t('timeline.threadsGridView');
  const mentionCount = allThreads
    .filter((th) => filter === 'all' || th.participated)
    .reduce((sum, th) => sum + Number(threadUnreads.get(th.rootEventId)?.mentions ?? 0), 0);

  const sendReadReceipts = useAtomValue(sendReadReceiptsAtom);
  const sendThreadReceipt = useCallback(
    (rootEventId: string) => {
      client
        .timelineOf(roomId, { type: 'thread', rootEventId })
        .then((timeline) => timeline.markAsRead(!sendReadReceipts))
        .then(() => queryClient.invalidateQueries({ queryKey: ['threadUnreads', roomId] }))
        .catch(() => {});
    },
    [client, roomId, sendReadReceipts, queryClient]
  );

  const markThreadRead = useCallback(
    (th: ThreadInfo) => {
      setThreadLastSeen({ ...threadLastSeen, [th.rootEventId]: String(latestTs(th)) });
      sendThreadReceipt(th.rootEventId);
    },
    [threadLastSeen, setThreadLastSeen, sendThreadReceipt]
  );

  const markAllRead = useCallback(() => {
    const newSeen: Record<string, string> = { ...threadLastSeen };
    for (const th of allThreads) {
      if (!threadUnreads.has(th.rootEventId)) continue;
      newSeen[th.rootEventId] = String(latestTs(th));
      sendThreadReceipt(th.rootEventId);
    }
    setThreadLastSeen(newSeen);
  }, [allThreads, threadUnreads, threadLastSeen, setThreadLastSeen, sendThreadReceipt]);

  return (
    <aside
      className={`${panelCss.sidePanel}${className ? ` ${className}` : ''}${expanded ? ` ${panelCss.sidePanelExpanded}` : ''}`}
      aria-label={t('timeline.threads')}
      style={!expanded ? { width: `${threadPanelWidth}px` } : undefined}
    >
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
      {!isForum && (
        <div className={panelCss.sidePanelHeader}>
          {onBack && <SidePanelBack onBack={onBack} />}
          <h2 className={`${panelCss.sidePanelTitle} ${css.threadListTitle}`}>
            {t('timeline.threads')}
            {mentionCount > 0 && (
              <span className={css.threadMentionCount}>
                {mentionCount > 99 ? '99+' : mentionCount}
              </span>
            )}
          </h2>
          {hasAnyUnread && (
            <Tooltip content={t('common.markAllRead')}>
              <button
                type="button"
                className={css.headerAction}
                onClick={markAllRead}
                aria-label={t('common.markAllRead')}
              >
                <EnvelopeSimpleOpenIcon size={16} />
              </button>
            </Tooltip>
          )}
          {!expanded && (
            <>
              <Tooltip content={t('explore.filterLabel')}>
                <button
                  type="button"
                  className={filter === 'my' ? css.headerActionActive : css.headerAction}
                  onClick={(e) => openChoices(e.currentTarget, filterOptions, filter, setFilter)}
                  aria-label={t('explore.filterLabel')}
                  aria-haspopup="menu"
                >
                  <FunnelSimpleIcon size={16} />
                </button>
              </Tooltip>
              <Tooltip content={t('nav.sortBy')}>
                <button
                  type="button"
                  className={css.headerAction}
                  onClick={(e) => openChoices(e.currentTarget, sortOptions, sort, setSort)}
                  aria-label={t('nav.sortBy')}
                  aria-haspopup="menu"
                >
                  <SortAscendingIcon size={16} />
                </button>
              </Tooltip>
            </>
          )}
          {!covers && (
            <Tooltip content={expanded ? t('common.collapse') : t('common.expand')}>
              <button
                type="button"
                className={panelCss.sidePanelClose}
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
              className={panelCss.sidePanelClose}
              onClick={onClose}
              aria-label={t('common.close')}
            >
              <XIcon size={16} />
            </button>
          </Tooltip>
        </div>
      )}

      {expanded && (
        <div className={isForum ? css.forumToolbar : css.threadSearch}>
          <div className={css.forumSearch}>
            <Input
              type="search"
              value={query}
              onChange={(e) => setSavedSearch({ roomId, query: e.target.value })}
              placeholder={searchLabel}
              aria-label={searchLabel}
              leadingIcon={<MagnifyingGlassIcon size={16} />}
            />
          </div>
          <Select
            value={filter}
            onChange={setFilter}
            options={filterOptions}
            icon={<FunnelSimpleIcon size={16} />}
            aria-label={t('explore.filterLabel')}
          />
          <Select
            value={sort}
            onChange={setSort}
            options={sortOptions}
            icon={<SortAscendingIcon size={16} />}
            aria-label={t('nav.sortBy')}
          />
          <IconButton
            type="button"
            size="lg"
            bordered
            tooltip={viewToggleLabel}
            aria-label={viewToggleLabel}
            onClick={() => setView(view === 'grid' ? 'list' : 'grid')}
          >
            {view === 'grid' ? <RowsIcon size={20} /> : <SquaresFourIcon size={20} />}
          </IconButton>
          {isForum && hasAnyUnread && (
            <IconButton
              type="button"
              size="lg"
              bordered
              tooltip={t('common.markAllRead')}
              aria-label={t('common.markAllRead')}
              onClick={markAllRead}
            >
              <EnvelopeSimpleOpenIcon size={20} />
            </IconButton>
          )}
          {forum && canPost && (
            <Button variant="primary" className={css.newPostButton} onClick={forum.onNewPost}>
              <PlusIcon size={16} weight="bold" />
              {t('forum.newThread')}
            </Button>
          )}
        </div>
      )}

      <ImagePacksProvider client={client} roomId={roomId}>
        <div
          ref={bodyRef}
          className={
            !expanded
              ? css.threadListBody
              : view === 'grid' && threads.length > 0
                ? css.threadGrid
                : css.threadCards
          }
          onScroll={(e) => {
            const el = e.currentTarget;
            if (el.scrollTop + el.clientHeight >= el.scrollHeight - 48) {
              loadMore();
            }
          }}
        >
          {threads.length === 0 && (status === 'loading' || loadingMore) ? (
            <>
              <SkeletonRow width1="55%" width2="35%" />
              <SkeletonRow width1="70%" width2="50%" />
              <SkeletonRow width1="45%" width2="60%" />
            </>
          ) : threads.length === 0 && status === 'error' ? (
            <div className={css.threadListError}>
              {t('timeline.threadListLoadFailed')}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setStatus('loading');
                  setRetryTick((n) => n + 1);
                }}
              >
                {t('common.retry')}
              </Button>
            </div>
          ) : threads.length === 0 ? (
            <div className={css.threadListEmpty}>
              {search
                ? t('common.noResults')
                : filter === 'my'
                  ? t('timeline.threadListEmptyMy')
                  : t('timeline.threadListEmpty')}
            </div>
          ) : (
            threads.map((thread) => {
              const rootId = thread.rootEventId;
              const senderId = thread.sender;
              const member = memberById.get(senderId);
              const persona = thread.persona;
              const senderName = nameOf(senderId, persona);
              const senderAvatar = personaAvatar(persona, member?.avatarUrl);
              const colorId = personaColorId(persona, senderId);
              const { title, preview, latestTitle: latestText } = thread;
              const lastTs = latestTs(thread);
              const unread = threadUnreads.get(rootId);
              const shownTitle =
                title || t(thread.deleted ? 'timeline.messageDeleted' : 'timeline.threadPanel');
              const time = (
                <span className={css.threadItemTime}>
                  {relativeTime(sort === 'newest' ? thread.timestamp : lastTs, i18n.language)}
                </span>
              );
              const isNew = !!unread || isNewPost(thread);
              const dot = isNew && (
                <span
                  className={
                    unread && unread.mentions > 0 ? css.threadItemDotDanger : css.threadItemDot
                  }
                />
              );
              const author = (
                <div className={css.threadItemAuthor}>
                  <Avatar
                    name={senderName}
                    id={colorId}
                    mxcUrl={senderAvatar}
                    client={client}
                    size="xs"
                    placeholder="logo"
                  />
                  <span
                    className={css.threadItemSender}
                    style={{ color: colorFor(senderId, colorId) }}
                  >
                    {senderName}
                  </span>
                </div>
              );
              const replyCount = (
                <span
                  className={css.threadItemReplyCount}
                  aria-label={t('timeline.threadReplies', { count: thread.replies })}
                >
                  <ChatDotsIcon size={12} />
                  {thread.replies}
                </span>
              );
              const latest = thread.latestSender && latestText && (
                <span className={css.threadItemLatest}>
                  <span
                    className={css.threadItemLatestName}
                    style={{
                      color: colorFor(
                        thread.latestSender,
                        personaColorId(thread.latestPersona, thread.latestSender)
                      ),
                    }}
                  >
                    <bdi>{nameOf(thread.latestSender, thread.latestPersona)}</bdi>:
                  </span>{' '}
                  <bdi>{latestText}</bdi>
                </span>
              );
              const markReadButton = unread && (
                <Tooltip placement="left" content={t('common.markRead')}>
                  <button
                    type="button"
                    className={css.markReadButton}
                    aria-label={t('common.markRead')}
                    onClick={(e) => {
                      e.stopPropagation();
                      markThreadRead(thread);
                    }}
                  >
                    <EnvelopeSimpleOpenIcon size={16} />
                  </button>
                </Tooltip>
              );

              const menuItems: ContextMenuItem[] = [
                ...(expanded && canReact && !thread.deleted
                  ? [
                      {
                        label: t('timeline.react'),
                        icon: <SmileyIcon size={16} />,
                        keepOpen: true,
                        onClick: (menu?: HTMLElement | null) => {
                          if (menu) pickReaction(rootId, menu);
                        },
                      },
                    ]
                  : []),
                {
                  label: t('common.markRead'),
                  icon: <EnvelopeSimpleOpenIcon size={16} />,
                  disabled: !unread,
                  onClick: () => markThreadRead(thread),
                },
              ];

              return (
                <div
                  key={rootId}
                  className={expanded ? css.threadCard : css.threadListItem}
                  role="button"
                  tabIndex={0}
                  onClick={() => selectThread(rootId)}
                  onContextMenu={(e) => openContextMenu(e, menuItems)}
                  {...prefetchThreadOnHover(client, roomId, rootId)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (isMenuOpenKey(e)) {
                      e.preventDefault();
                      openContextMenuAt(
                        menuItems,
                        anchorFromElement(e.currentTarget),
                        e.currentTarget
                      );
                      return;
                    }
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      selectThread(rootId);
                    }
                  }}
                >
                  {expanded ? (
                    <>
                      <div className={isNew ? css.threadCardTitleUnread : css.threadCardTitle}>
                        {shownTitle}
                      </div>
                      {author}
                      {preview && (
                        <div
                          className={
                            view === 'grid' ? css.threadCardPreviewGrid : css.threadCardPreview
                          }
                        >
                          {preview}
                        </div>
                      )}
                      <ThreadReactions
                        client={client}
                        roomId={roomId}
                        rootEventId={rootId}
                        canReact={canReact}
                        nameOf={nameOf}
                      />
                      <div className={css.threadCardFooter}>
                        {replyCount}
                        {view === 'list' && latest}
                        <span className={css.threadCardEnd}>
                          {markReadButton}
                          {time}
                          {dot}
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className={css.threadItemContent}>
                        <div className={css.threadItemMeta}>
                          <span
                            className={`${unread ? css.threadItemTitleUnread : css.threadItemTitle}${preview ? '' : ` ${css.threadItemTitleAlone}`}`}
                          >
                            {shownTitle}
                          </span>
                          {time}
                          {dot}
                        </div>
                        {preview && <div className={css.threadItemPreview}>{preview}</div>}
                        <div className={css.threadItemFooter}>
                          {author}
                          {replyCount}
                          {latest}
                          {markReadButton}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>
      </ImagePacksProvider>
    </aside>
  );
}

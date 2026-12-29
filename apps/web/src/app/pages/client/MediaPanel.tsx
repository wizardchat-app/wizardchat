import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useAtomValue } from 'jotai';
import {
  ChatCircleIcon,
  DownloadSimpleIcon,
  FileIcon,
  ImagesIcon,
  LinkSimpleIcon,
  type Icon,
} from '@phosphor-icons/react';
import type { WizardClient } from '@wizardchat/core';
import { EmptyState } from '@/app/components/EmptyState';
import { ArrowSquareOutIcon } from '@/app/components/icons/directional';
import { useTimeline } from '@/app/data';
import { SkeletonRow } from '@/app/features/timeline/SkeletonRow';
import * as timelineCss from '@/app/features/timeline/Timeline.css';
import { FileCard } from '@/app/features/timeline/message/FileCard';
import {
  ItemActionButtons,
  actionMenuItems,
  type ItemAction,
} from '@/app/features/timeline/message/ItemActions';
import {
  MediaThumb,
  RoomMediaViewerProvider,
  useMediaCovers,
  useRoomMediaViewer,
} from '@/app/features/timeline/message/RoomMediaViewer';
import { useDecryptedMedia } from '@/app/features/timeline/message/encryption';
import { isEventEntry } from '@/app/features/timeline/message/entry';
import {
  collectRoomFiles,
  collectRoomLinks,
  collectRoomMedia,
  type RoomFileItem,
  type RoomLinkItem,
  type RoomMediaItem,
  type SharedItem,
} from '@/app/features/timeline/message/roomMedia';
import { useSaveMedia } from '@/app/features/timeline/message/useSaveMedia';
import { useContextMenu } from '@/app/hooks/useContextMenu';
import { useContextMenuTrigger } from '@/app/hooks/useContextMenuTrigger';
import { useBuildContext } from '@/app/hooks/useTimeline';
import { useTimeFormat } from '@/app/hooks/useTimeFormat';
import { optimisticRedactedIdsAtom } from '@/app/store/atoms';
import { SidePanel } from './SidePanel';
import * as listCss from './ThreadListPanel.css';
import * as css from './MediaPanel.css';

const DISPLAY = { groupImages: false };
const MAIN = { type: 'main' } as const;
const LOAD_AHEAD = '600px';
const LOAD_PAUSE_MS = 150;
const EMPTY_LOAD_PAUSE_MS = 2000;

const TABS = [
  {
    id: 'media',
    label: 'timeline.mediaTabMedia',
    empty: 'timeline.noPhotosOrVideos',
    Icon: ImagesIcon,
  },
  { id: 'docs', label: 'timeline.mediaTabDocs', empty: 'timeline.noDocuments', Icon: FileIcon },
  { id: 'links', label: 'timeline.mediaTabLinks', empty: 'timeline.noLinks', Icon: LinkSimpleIcon },
] as const satisfies readonly { id: string; label: string; empty: string; Icon: Icon }[];

interface MonthsProps<T> {
  items: T[];
  className: string;
  render: (item: T, index: number) => ReactNode;
}

function Months<T extends SharedItem>({ items, className, render }: MonthsProps<T>) {
  const { i18n } = useTranslation();
  const months = useMemo(() => {
    const format = new Intl.DateTimeFormat(i18n.language, { month: 'long', year: 'numeric' });
    const result: { label: string; items: { item: T; index: number }[] }[] = [];
    for (let index = items.length - 1; index >= 0; index--) {
      const item = items[index];
      const label = format.format(item.timestamp);
      if (result.at(-1)?.label !== label) result.push({ label, items: [] });
      result.at(-1)?.items.push({ item, index });
    }
    return result;
  }, [items, i18n.language]);

  return months.map((month) => (
    <section key={`${month.label}:${month.items[0].item.key}`} aria-label={month.label}>
      <h3 className={css.month}>{month.label}</h3>
      <div className={className}>{month.items.map(({ item, index }) => render(item, index))}</div>
    </section>
  ));
}

function useShowInChatAction() {
  const { t } = useTranslation();
  const viewer = useRoomMediaViewer();
  return useCallback(
    (item: SharedItem): ItemAction[] => {
      const onClick = viewer?.showInChat(item.entry);
      return onClick
        ? [{ label: t('settings.appearance.showInChat'), Icon: ChatCircleIcon, onClick }]
        : [];
    },
    [viewer, t]
  );
}

interface MediaGridProps {
  items: RoomMediaItem[];
  client: WizardClient;
  roomId: string;
}

function MediaGrid({ items, client, roomId }: MediaGridProps) {
  const viewer = useRoomMediaViewer();
  const { t } = useTranslation();
  const { isCovered, reveal } = useMediaCovers(roomId);
  const { openContextMenu } = useContextMenu();
  const saveMedia = useSaveMedia(client);
  const showInChat = useShowInChatAction();
  const select = useCallback(
    (index: number) => {
      const item = items[index];
      if (!item) return;
      if (isCovered(item)) reveal(item);
      else viewer?.open(item.key);
    },
    [items, isCovered, reveal, viewer]
  );
  const openMenu = useCallback(
    (e: MouseEvent, index: number) => {
      const item = items[index];
      if (!item) return;
      const actions: ItemAction[] = [
        {
          label: t('common.download'),
          Icon: DownloadSimpleIcon,
          onClick: () => saveMedia(item.media),
        },
        ...showInChat(item),
      ];
      openContextMenu(e, actionMenuItems(actions));
    },
    [items, t, saveMedia, showInChat, openContextMenu]
  );

  return (
    <Months
      items={items}
      className={css.grid}
      render={(item, index) => (
        <MediaThumb
          key={item.key}
          item={item}
          client={client}
          index={index}
          covered={isCovered(item)}
          className={css.tile}
          onSelect={select}
          onMenu={openMenu}
        />
      )}
    />
  );
}

function SentBy({ item }: { item: SharedItem }) {
  const timeFormat = useTimeFormat();
  return (
    <>
      <bdi>{item.senderName}</bdi> · {timeFormat.dateTime(item.timestamp)}
    </>
  );
}

function FileRow({ item, client }: { item: RoomFileItem; client: WizardClient }) {
  const { requestFullRes } = useDecryptedMedia(item.entry, client, { previewOnly: true });
  const showInChat = useShowInChatAction();
  return (
    <FileCard
      media={item.media}
      requestFullRes={requestFullRes}
      className={css.row}
      note={<SentBy item={item} />}
      extraActions={showInChat(item)}
    />
  );
}

function LinkRow({ item }: { item: RoomLinkItem }) {
  const { t } = useTranslation();
  const showInChat = useShowInChatAction();
  const open: ItemAction = {
    label: t('common.open'),
    Icon: ArrowSquareOutIcon,
    onClick: () => void window.open(item.url, '_blank', 'noopener,noreferrer'),
  };
  const copyLink: ItemAction = {
    label: t('common.copyLink'),
    Icon: LinkSimpleIcon,
    onClick: () => void navigator.clipboard.writeText(item.url).catch(() => {}),
  };
  const menu = useContextMenuTrigger(() => actionMenuItems([open, copyLink, ...showInChat(item)]));
  return (
    <div className={css.row} {...menu}>
      <span className={timelineCss.fileIcon}>
        <LinkSimpleIcon size={20} />
      </span>
      <a
        href={item.url}
        target="_blank"
        rel="noopener noreferrer"
        title={item.url}
        className={timelineCss.fileInfo}
      >
        <span className={timelineCss.fileName}>
          {item.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
        </span>
        <span className={timelineCss.fileSize}>
          <SentBy item={item} />
        </span>
      </a>
      <ItemActionButtons actions={[open, ...showInChat(item)]} />
    </div>
  );
}

interface MediaPanelProps {
  client: WizardClient;
  roomId: string;
  className?: string;
  onJumpToEvent: (eventId: string) => void;
  onBack?: () => void;
  onClose: () => void;
}

export function MediaPanel({
  client,
  roomId,
  className,
  onJumpToEvent,
  onBack,
  onClose,
}: MediaPanelProps) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('media');
  const { entries, atStart, loading, loadOlder, timeline } = useTimeline(
    client,
    roomId,
    MAIN,
    true,
    DISPLAY
  );
  const events = useMemo(() => entries.filter(isEventEntry), [entries]);
  const buildContext = useBuildContext(client, roomId);
  const redactedIds = useAtomValue(optimisticRedactedIdsAtom);

  const media = useMemo(
    () => (tab === 'media' ? collectRoomMedia(events, buildContext, redactedIds) : []),
    [tab, events, buildContext, redactedIds]
  );
  const files = useMemo(
    () => (tab === 'docs' ? collectRoomFiles(events, buildContext, redactedIds) : []),
    [tab, events, buildContext, redactedIds]
  );
  const links = useMemo(
    () => (tab === 'links' ? collectRoomLinks(events, buildContext, redactedIds) : []),
    [tab, events, buildContext, redactedIds]
  );
  const isEmpty = media.length + files.length + links.length === 0;

  const bodyRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const [nearEnd, setNearEnd] = useState(false);
  useEffect(() => {
    const more = moreRef.current;
    if (!more) return undefined;
    const observer = new IntersectionObserver((seen) => setNearEnd(!!seen.at(-1)?.isIntersecting), {
      root: bodyRef.current,
      rootMargin: LOAD_AHEAD,
    });
    observer.observe(more);
    return () => observer.disconnect();
  }, []);

  const loadedRef = useRef(0);
  useEffect(() => {
    if (!nearEnd || !timeline || loading || atStart) return undefined;
    const pause = events.length > loadedRef.current ? LOAD_PAUSE_MS : EMPTY_LOAD_PAUSE_MS;
    const timer = setTimeout(() => {
      loadedRef.current = events.length;
      void loadOlder();
    }, pause);
    return () => clearTimeout(timer);
  }, [nearEnd, timeline, loading, atStart, events.length, loadOlder]);

  const { empty, Icon: EmptyIcon } = TABS.find(({ id }) => id === tab) ?? TABS[0];

  return (
    <SidePanel
      title={t('timeline.mediaLinksAndDocs')}
      className={className}
      onBack={onBack}
      onClose={onClose}
    >
      <div className={listCss.threadTabs} role="tablist">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? listCss.threadTabActive : listCss.threadTab}
            onClick={() => {
              setTab(id);
              bodyRef.current?.scrollTo({ top: 0 });
            }}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <RoomMediaViewerProvider
        client={client}
        roomId={roomId}
        onJumpToEvent={onJumpToEvent}
        events={events}
        buildContext={buildContext}
        redactedIds={redactedIds}
        canPaginateBack={!atStart}
        canPaginateForward={false}
        isPaginating={loading}
        paginate={loadOlder}
      >
        <div ref={bodyRef} className={listCss.threadListBody}>
          <MediaGrid items={media} client={client} roomId={roomId} />
          <Months
            items={files}
            className={css.list}
            render={(item) => <FileRow key={item.key} item={item} client={client} />}
          />
          <Months
            items={links}
            className={css.list}
            render={(item) => <LinkRow key={item.key} item={item} />}
          />
          {atStart && isEmpty && <EmptyState icon={<EmptyIcon size={32} />}>{t(empty)}</EmptyState>}
          <div ref={moreRef} className={css.more}>
            {!atStart && <SkeletonRow width1="55%" width2="35%" />}
          </div>
        </div>
      </RoomMediaViewerProvider>
    </SidePanel>
  );
}

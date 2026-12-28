import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { useAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { EyeSlashIcon, PlayIcon } from '@phosphor-icons/react';
import type { WizardClient } from '@wizardchat/core';
import { MediaLightbox, type LightboxMedia } from '@/app/components/MediaLightbox/MediaLightbox';
import type { BuildContext } from '@/app/hooks/useTimeline';
import { scrollBehavior } from '@/app/hooks/useReducedMotion';
import { hiddenMediaAtom } from '@/app/store/atoms';
import { mediaLabel, type EventEntry } from './entry';
import { useDecryptedMedia } from './encryption';
import { useMediaCoveredByPreference } from './privacy';
import { collectRoomMedia, type RoomMediaItem } from './roomMedia';
import * as css from './RoomMediaViewer.css';

const PAGINATE_WITHIN = 3;

interface OpenOptions {
  initialTime?: number;
}

interface RoomMediaViewerApi {
  open: (key: string, options?: OpenOptions) => boolean;
  markRevealed: (keys: readonly string[]) => void;
  showInChat: (entry: EventEntry | undefined) => (() => void) | undefined;
  openAllMedia?: () => void;
}

const RoomMediaViewerContext = createContext<RoomMediaViewerApi | null>(null);
const RevealedMediaContext = createContext<ReadonlySet<string>>(new Set());

export function useRoomMediaViewer(): RoomMediaViewerApi | null {
  return useContext(RoomMediaViewerContext);
}

export function useMediaCovers(roomId: string) {
  const viewer = useRoomMediaViewer();
  const revealed = useContext(RevealedMediaContext);
  const coveredByPreference = useMediaCoveredByPreference(roomId);
  const [hiddenMedia, setHiddenMedia] = useAtom(hiddenMediaAtom);

  const isCovered = useCallback(
    (item: RoomMediaItem) =>
      !revealed.has(item.key) &&
      (item.media.spoiler || coveredByPreference || hiddenMedia[item.eventId] === true),
    [revealed, coveredByPreference, hiddenMedia]
  );

  const reveal = useCallback(
    (item: RoomMediaItem) => {
      viewer?.markRevealed([item.key]);
      setHiddenMedia((prev) => {
        if (prev[item.eventId] !== true) return prev;
        const next = { ...prev };
        delete next[item.eventId];
        return next;
      });
    },
    [viewer, setHiddenMedia]
  );

  return { isCovered, reveal };
}

interface TimelineSource {
  events: Parameters<typeof collectRoomMedia>[0];
  buildContext: BuildContext;
  redactedIds: ReadonlySet<string>;
  canPaginateBack: boolean;
  canPaginateForward: boolean;
  isPaginating: boolean;
  paginate: (backwards: boolean) => Promise<void>;
}

interface ProviderProps extends TimelineSource {
  client: WizardClient;
  roomId: string;
  onJumpToEvent: (eventId: string) => void;
  onOpenAllMedia?: () => void;
  children: ReactNode;
}

export function RoomMediaViewerProvider({
  client,
  roomId,
  onJumpToEvent,
  onOpenAllMedia,
  children,
  ...source
}: ProviderProps) {
  const [opened, setOpened] = useState<{ key: string; initialTime: number } | null>(null);
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(() => new Set());
  const sourceRef = useRef(source);
  sourceRef.current = source;

  useEffect(() => {
    setOpened(null);
    setRevealed(new Set());
  }, [roomId]);

  const markRevealed = useCallback((keys: readonly string[]) => {
    setRevealed((prev) => {
      if (keys.every((key) => prev.has(key))) return prev;
      const next = new Set(prev);
      for (const key of keys) next.add(key);
      return next;
    });
  }, []);

  const open = useCallback(
    (key: string, options?: OpenOptions) => {
      const { events, buildContext, redactedIds } = sourceRef.current;
      const found = collectRoomMedia(events, buildContext, redactedIds).some(
        (item) => item.key === key
      );
      if (!found) return false;
      markRevealed([key]);
      setOpened({ key, initialTime: options?.initialTime ?? 0 });
      return true;
    },
    [markRevealed]
  );

  const close = useCallback(() => setOpened(null), []);

  const showInChat = useCallback(
    (entry: EventEntry | undefined) => {
      const eventId = entry?.eventId;
      return eventId ? () => onJumpToEvent(eventId) : undefined;
    },
    [onJumpToEvent]
  );

  const api = useMemo(
    () => ({ open, markRevealed, showInChat, openAllMedia: onOpenAllMedia }),
    [open, markRevealed, showInChat, onOpenAllMedia]
  );

  return (
    <RoomMediaViewerContext.Provider value={api}>
      <RevealedMediaContext.Provider value={revealed}>
        {children}
        {opened && (
          <RoomMediaLightbox
            key={`${opened.key}:${opened.initialTime}`}
            client={client}
            roomId={roomId}
            initialKey={opened.key}
            initialTime={opened.initialTime}
            onClose={close}
            {...source}
          />
        )}
      </RevealedMediaContext.Provider>
    </RoomMediaViewerContext.Provider>
  );
}

interface SlideSource {
  src: string | null;
  poster: string | null;
  loadingFull: boolean;
}

function sameSource(a: SlideSource | undefined, b: SlideSource): boolean {
  return !!a && a.src === b.src && a.poster === b.poster && a.loadingFull === b.loadingFull;
}

interface SlideLoaderProps {
  item: RoomMediaItem;
  client: WizardClient;
  active: boolean;
  onChange: (key: string, source: SlideSource | null) => void;
}

function SlideLoader({ item, client, active, onChange }: SlideLoaderProps) {
  const isVideo = item.kind === 'video';
  const { mediaSrc, thumbnailSrc, requestFullRes } = useDecryptedMedia(item.entry, client, {
    previewOnly: isVideo && !active,
    showErrors: active,
  });
  const [full, setFull] = useState<string | null>(null);
  const [loadingFull, setLoadingFull] = useState(!isVideo);
  const requestFullResRef = useRef(requestFullRes);
  requestFullResRef.current = requestFullRes;

  const { key } = item;
  useEffect(() => {
    if (isVideo) return undefined;
    let cancelled = false;
    void requestFullResRef.current().then((url) => {
      if (cancelled) return;
      setFull(url);
      setLoadingFull(false);
    });
    return () => {
      cancelled = true;
    };
  }, [isVideo, key]);

  const src = full ?? mediaSrc;
  useEffect(() => {
    onChange(key, { src, poster: thumbnailSrc, loadingFull });
  }, [key, src, thumbnailSrc, loadingFull, onChange]);
  useEffect(() => () => onChange(key, null), [key, onChange]);

  return null;
}

interface MediaThumbProps {
  item: RoomMediaItem;
  client: WizardClient;
  index: number;
  covered: boolean;
  className: string;
  current?: boolean;
  onSelect: (index: number) => void;
  onMenu?: (e: MouseEvent, index: number) => void;
}

export const MediaThumb = memo(function MediaThumb({
  item,
  client,
  index,
  covered,
  className,
  current,
  onSelect,
  onMenu,
}: MediaThumbProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const { mediaSrc, thumbnailSrc } = useDecryptedMedia(item.entry, client, {
    enabled: !covered,
    targetRef: ref,
    previewOnly: true,
    showErrors: false,
  });
  const src = covered ? null : item.kind === 'video' ? thumbnailSrc : mediaSrc;

  return (
    <button
      ref={ref}
      type="button"
      className={className}
      onClick={() => onSelect(index)}
      onContextMenu={onMenu && ((e) => onMenu(e, index))}
      aria-label={mediaLabel(item.media)}
      aria-current={current || undefined}
      data-current={current || undefined}
    >
      {src ? (
        <img src={src} alt="" className={css.thumbImg} draggable={false} />
      ) : covered ? (
        <EyeSlashIcon size={18} />
      ) : null}
      {item.kind === 'video' && (
        <span className={css.videoBadge}>
          <PlayIcon size={9} weight="fill" />
        </span>
      )}
    </button>
  );
});

interface MediaStripProps {
  media: RoomMediaItem[];
  client: WizardClient;
  index: number;
  isCovered: (item: RoomMediaItem) => boolean;
  onSelect: (index: number) => void;
}

function MediaStrip({ media, client, index, isCovered, onSelect }: MediaStripProps) {
  const ref = useRef<HTMLDivElement>(null);
  const scrolledRef = useRef(false);
  const currentKey = media[index]?.key;

  useEffect(() => {
    const el = ref.current?.querySelector('[data-current]');
    if (!el) return;
    el.scrollIntoView({
      inline: 'center',
      block: 'nearest',
      behavior: scrolledRef.current ? scrollBehavior() : 'auto',
    });
    scrolledRef.current = true;
  }, [currentKey, media.length]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const onWheel = (e: WheelEvent) => {
      e.stopPropagation();
      if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  return (
    <div ref={ref} className={css.strip} data-no-swipe>
      {media.map((item, i) => (
        <MediaThumb
          key={item.key}
          item={item}
          client={client}
          index={i}
          covered={isCovered(item)}
          className={i === index ? `${css.thumb} ${css.thumbCurrent}` : css.thumb}
          current={i === index}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}

interface RoomMediaLightboxProps extends TimelineSource {
  client: WizardClient;
  roomId: string;
  initialKey: string;
  initialTime: number;
  onClose: () => void;
}

function nearestByTime(media: RoomMediaItem[], timestamp: number): number {
  let best = -1;
  let bestDiff = Infinity;
  media.forEach((item, i) => {
    const diff = Math.abs(item.timestamp - timestamp);
    if (diff < bestDiff) {
      best = i;
      bestDiff = diff;
    }
  });
  return best;
}

function RoomMediaLightbox({
  client,
  roomId,
  initialKey,
  initialTime,
  onClose,
  events,
  buildContext,
  redactedIds,
  canPaginateBack,
  canPaginateForward,
  isPaginating,
  paginate,
}: RoomMediaLightboxProps) {
  const { t } = useTranslation();
  const viewer = useRoomMediaViewer();
  const { isCovered, reveal } = useMediaCovers(roomId);

  const media = useMemo(
    () => collectRoomMedia(events, buildContext, redactedIds),
    [events, buildContext, redactedIds]
  );

  const [currentKey, setCurrentKey] = useState(initialKey);
  const lastTimestampRef = useRef<number | null>(null);
  const foundIndex = media.findIndex((item) => item.key === currentKey);
  const index =
    foundIndex !== -1
      ? foundIndex
      : lastTimestampRef.current !== null
        ? nearestByTime(media, lastTimestampRef.current)
        : -1;
  const current = index !== -1 ? media[index] : undefined;
  if (current) lastTimestampRef.current = current.timestamp;

  const eventsLength = events.length;
  useEffect(() => {
    if (!current) {
      if (eventsLength > 0) onClose();
    } else if (current.key !== currentKey) {
      setCurrentKey(current.key);
    }
  }, [current, currentKey, eventsLength, onClose]);

  const [sources, setSources] = useState<Readonly<Record<string, SlideSource>>>({});
  const handleSource = useCallback((key: string, source: SlideSource | null) => {
    setSources((prev) => {
      if (source === null) {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return sameSource(prev[key], source) ? prev : { ...prev, [key]: source };
    });
  }, []);

  const stalledRef = useRef<{ backwards: boolean; length: number } | null>(null);
  useEffect(() => {
    if (index === -1 || isPaginating) return;
    const nearOldest = index < PAGINATE_WITHIN && canPaginateBack;
    const nearNewest = index >= media.length - PAGINATE_WITHIN && canPaginateForward;
    const backwards = nearOldest;
    if (!nearOldest && !nearNewest) return;
    const stalled = stalledRef.current;
    if (stalled && stalled.backwards === backwards && stalled.length === eventsLength) return;
    stalledRef.current = { backwards, length: eventsLength };
    void paginate(backwards);
  }, [
    index,
    media.length,
    isPaginating,
    canPaginateBack,
    canPaginateForward,
    eventsLength,
    paginate,
  ]);

  const selectIndex = useCallback(
    (i: number) => {
      const item = media[i];
      if (item) setCurrentKey(item.key);
    },
    [media]
  );
  const goPrev = useCallback(() => selectIndex(index - 1), [selectIndex, index]);
  const goNext = useCallback(() => selectIndex(index + 1), [selectIndex, index]);

  const handleReveal = useCallback(
    (i: number) => {
      const item = media[i];
      if (item) reveal(item);
    },
    [media, reveal]
  );

  const items = useMemo(
    () =>
      media.map((item): LightboxMedia => {
        const covered = isCovered(item);
        const source = covered ? undefined : sources[item.key];
        return {
          key: item.key,
          type: item.kind,
          src: source?.src ?? null,
          poster: source?.poster ?? null,
          loadingFull: source?.loadingFull ?? false,
          source: item.media.source,
          initialTime: item.key === initialKey ? initialTime : undefined,
          filename: mediaLabel(item.media),
          isSpoiler: covered,
          spoilerReason: item.media.spoilerReason ?? undefined,
          label: covered && !item.media.spoiler ? t('timeline.showMedia') : undefined,
          revealed: !covered,
          senderName: item.senderName,
          senderAvatar: item.senderAvatar,
          senderColorId: item.senderColorId,
          timestamp: item.timestamp,
        };
      }),
    [media, isCovered, sources, initialKey, initialTime, t]
  );

  if (!current) return null;

  const loaders = [index - 1, index, index + 1]
    .map((i) => media[i])
    .filter((item): item is RoomMediaItem => item !== undefined && !isCovered(item));

  return (
    <>
      <MediaLightbox
        items={items}
        itemIndex={index}
        onPrev={goPrev}
        onNext={goNext}
        onRevealItem={handleReveal}
        onShowInChat={viewer?.showInChat(current.entry)}
        onShowAll={viewer?.openAllMedia}
        client={client}
        onClose={onClose}
        thumbnails={
          media.length > 1 ? (
            <MediaStrip
              media={media}
              client={client}
              index={index}
              isCovered={isCovered}
              onSelect={selectIndex}
            />
          ) : undefined
        }
      />
      {loaders.map((item) => (
        <SlideLoader
          key={item.key}
          item={item}
          client={client}
          active={item.key === current.key}
          onChange={handleSource}
        />
      ))}
    </>
  );
}

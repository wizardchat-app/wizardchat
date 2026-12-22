import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useAtomValue } from 'jotai';
import { XIcon, StarIcon, TrendUpIcon } from '@phosphor-icons/react';
import { ArrowLeftIcon } from '@/app/components/icons/directional';
import type { WizardClient as MatrixClient } from '@wizardchat/core';
import { useRoom } from '@/app/data';
import { useToast } from '@/app/hooks/useToast';
import { Tooltip } from '@/app/components/Tooltip';
import { Spinner } from '@/app/components/Spinner';
import { EmptyState } from '@/app/components/EmptyState';
import { useCoarsePointer } from '@/app/hooks/useCoarsePointer';
import { useReducedMotion } from '@/app/hooks/useReducedMotion';
import { autoplayGifsAtom } from '@/app/store/atoms';
import { probeIsAnimated } from '../utils/imageAnimation';
import { getImageDimensions } from './imageDimensions';
import { cacheOwnUpload } from '../message/mediaCache';
import { sendRawEvent, type ReplyTarget } from './sendMessageContent';
import { useComposerTimeline } from './composerTimeline';
import { getErrorMessage } from '@/util/error';
import { GIF_FAVOURITES_CAP, useGifFavourites } from '@/app/hooks/useGifFavourites';
import { clientConfig } from '@/client/config';
import * as css from './GifPicker.css';

const gifApi = () => `${clientConfig().gifApiUrl}/v1/gifs`;

const CATEGORIES = [
  { name: 'hello', gifId: 'xT9IgG50Fb7Mi0prBC' },
  { name: 'lol', gifId: '12PIT4DOj6Tgek' },
  { name: 'love', gifId: 'gjHkRHSuHqu99y9Yjt' },
  { name: 'happy birthday', gifId: '3oEhn78T277GKAq6Gc' },
  { name: 'thank you', gifId: 'fWfowxJtHySJ0SGCgN' },
  { name: 'excited', gifId: 'fUQ4rhUZJYiQsas6WD' },
  { name: 'yes', gifId: 'fkD36jhiqzJ9m' },
  { name: 'no', gifId: 'nR4L10XlJcSeQ' },
  { name: 'good morning', gifId: 'klL4DXy3Gup1d57mI7' },
  { name: 'good night', gifId: 'ZOwljDSMNr1rV76DMc' },
  { name: 'sad', gifId: 'P53TSsopKicrm' },
  { name: 'facepalm', gifId: '3og0INyCmHlNylks9O' },
  { name: 'applause', gifId: '8FYF17sVn6kBq' },
  { name: 'hug', gifId: 'IzXiddo2twMmdmU8Lv' },
  { name: 'sorry', gifId: '5Gb6pmAu8o0Ba' },
  { name: 'shrug', gifId: 'SAHGcjT1jNvDB6oxI8' },
];

type View = { kind: 'tiles' | 'trending' | 'favourites' } | { kind: 'category'; name: string };

const giphyId = (url: string) => /giphy\.com\/(?:.*\/)?(\w+)\/[^/]+$/.exec(url)?.[1];

interface GiphyImage {
  url: string;
  width: string;
  height: string;
  size?: string;
}

interface GiphyGif {
  id: string;
  title: string;
  images: {
    fixed_height: GiphyImage;
    fixed_width?: GiphyImage;
    downsized?: GiphyImage;
    original: GiphyImage;
  };
}

function getThumb(gif: GiphyGif): GiphyImage {
  return gif.images.fixed_width || gif.images.fixed_height;
}

function renditionSize(image: GiphyImage): { w: number; h: number } | undefined {
  const w = Number(image.width);
  const h = Number(image.height);
  return w > 0 && h > 0 ? { w, h } : undefined;
}

function getAspect(gif: GiphyGif): number {
  const thumb = getThumb(gif);
  const w = Number(thumb.width) || 1;
  const h = Number(thumb.height) || 1;
  return h === 0 ? 1 : w / h;
}

interface GridItem {
  key: string;
  src: string;
  size?: { w: number; h: number };
  alt: string;
  aspect: number;
}

interface Props {
  client: MatrixClient;
  roomId: string;
  threadId?: string | null;
  naked?: boolean;
  onClose: () => void;
  onStatusChange?: (sending: boolean) => void;
  replyTo?: ReplyTarget | null;
  onReplySent?: () => void;
}

export function GifPicker({
  client,
  roomId,
  threadId,
  naked,
  onClose,
  onStatusChange,
  replyTo,
  onReplySent,
}: Props) {
  const { t } = useTranslation();
  const coarse = useCoarsePointer();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ term: string; gifs: GiphyGif[] } | null>(null);
  const [trending, setTrending] = useState<GiphyGif[]>([]);
  const { favourites, toggleFavourite } = useGifFavourites(client);
  const [aspects, setAspects] = useState<Record<string, number>>({});
  const [view, setView] = useState<View>({ kind: 'tiles' });
  const autoplayGifs = useAtomValue(autoplayGifsAtom);
  const reducedMotion = useReducedMotion();
  const gridRef = useRef<HTMLDivElement>(null);
  const tilesScroll = useRef(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const toast = useToast();
  const getTimeline = useComposerTimeline(client, roomId, threadId);
  const isEncrypted = useRoom(roomId)?.isEncrypted ?? false;
  const mounted = useRef(false);

  // Fetch trending GIFs on mount
  useEffect(() => {
    if (mounted.current) return;
    mounted.current = true;
    (async () => {
      try {
        const res = await fetch(`${gifApi()}/trending?limit=30`);
        const data = await res.json();
        setTrending(data.data || []);
      } catch {
        // ignore
      }
    })();
  }, []);

  const hasQuery = !!query.trim();
  const category = view.kind === 'category' ? view.name : '';
  const term = query.trim() || category;
  const searching = !!term && found?.term !== term;
  const results = found && found.term === term ? found.gifs : [];

  useEffect(() => {
    if (!term) return undefined;
    let cancelled = false;
    const timer = setTimeout(
      async () => {
        let gifs: GiphyGif[] = [];
        try {
          const res = await fetch(`${gifApi()}/search?q=${encodeURIComponent(term)}&limit=30`);
          const data = await res.json();
          gifs = data.data || [];
        } catch {
          // ignore
        }
        if (!cancelled) setFound({ term, gifs });
      },
      hasQuery ? 400 : 0
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term, hasQuery]);

  const showTiles = !hasQuery && view.kind === 'tiles';

  useLayoutEffect(() => {
    if (gridRef.current) gridRef.current.scrollTop = showTiles ? tilesScroll.current : 0;
  }, [showTiles]);

  useEffect(() => {
    if (naked) return;
    const onMouseDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose, naked]);

  const sendImage = useCallback(
    async (url: string, size?: { w: number; h: number }) => {
      onClose();
      onStatusChange?.(true);
      try {
        const res = await fetch(url);
        const blob = await res.blob();
        const fileName = url.split('/').pop() || 'gif';
        const file = new File([blob], fileName, { type: blob.type || 'image/gif' });

        const mimetype = file.type || 'image/gif';
        const bytes = new Uint8Array(await file.arrayBuffer());
        const [source, isAnimated, dims, timeline] = await Promise.all([
          isEncrypted
            ? client.uploadEncryptedMedia(bytes).then((encrypted) => ({ file: encrypted }))
            : client.uploadMedia(bytes, mimetype).then((mxc) => ({ url: mxc })),
          probeIsAnimated(mimetype, file),
          size ?? getImageDimensions(file),
          getTimeline(),
        ]);
        cacheOwnUpload(source, file, mimetype);
        const info: Record<string, unknown> = {
          mimetype,
          size: file.size,
        };
        if (typeof isAnimated === 'boolean') info.is_animated = isAnimated;
        if (dims) {
          info.w = dims.w;
          info.h = dims.h;
        }

        const content: Record<string, unknown> = {
          msgtype: 'm.image',
          body: 'GIF.gif',
          info: { ...info, is_animated: isAnimated ?? true },
          ...source,
        };

        await sendRawEvent('m.room.message', content, {
          timeline,
          threadId,
          replyTo,
          myId: client.userId() ?? '',
        });
        if (replyTo) onReplySent?.();
      } catch (err) {
        toast.error(t('common.error', { error: getErrorMessage(err) }));
      } finally {
        onStatusChange?.(false);
      }
    },
    [
      client,
      isEncrypted,
      threadId,
      getTimeline,
      onClose,
      onStatusChange,
      replyTo,
      onReplySent,
      toast,
      t,
    ]
  );

  const isFavourite = useCallback((url: string) => favourites.includes(url), [favourites]);

  const apiItem = useCallback(
    (gif: GiphyGif): GridItem => ({
      key: gif.id,
      src: gif.images.downsized?.url ?? gif.images.original.url,
      size: renditionSize(gif.images.downsized ?? gif.images.original),
      alt: gif.title,
      aspect: getAspect(gif),
    }),
    []
  );

  const buildColumns = (items: GridItem[]): [GridItem[], GridItem[]] => {
    const col1: GridItem[] = [];
    const col2: GridItem[] = [];
    let h1 = 0;
    let h2 = 0;
    for (const item of items) {
      if (h1 <= h2) {
        col1.push(item);
        h1 += item.aspect;
      } else {
        col2.push(item);
        h2 += item.aspect;
      }
    }
    return [col1, col2];
  };

  const renderItem = (item: GridItem) => {
    const fav = isFavourite(item.src);
    const full = !fav && favourites.length >= GIF_FAVOURITES_CAP;
    const favLabel = fav
      ? t('room.removeFavourite')
      : full
        ? t('composer.favouritesFull')
        : t('room.addFavourite');
    return (
      <div
        key={item.key}
        className={css.gifItem}
        style={{ aspectRatio: String(item.aspect) }}
        role="button"
        tabIndex={0}
        onClick={() => sendImage(item.src, item.size)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            sendImage(item.src, item.size);
          }
        }}
      >
        <img
          className={css.gifImg}
          src={item.src}
          alt={item.alt}
          loading="lazy"
          onLoad={(e) => {
            if (!isFavourite(item.src)) return;
            const img = e.currentTarget;
            const w = img.naturalWidth;
            const h = img.naturalHeight;
            if (w > 0 && h > 0) {
              const ar = w / h;
              setAspects((prev) => (prev[item.src] === ar ? prev : { ...prev, [item.src]: ar }));
            }
          }}
        />
        <Tooltip content={favLabel} placement="top">
          <button
            type="button"
            className={css.favBtn}
            data-active={fav}
            data-coarse={coarse}
            aria-disabled={full}
            onClick={(e) => {
              e.stopPropagation();
              if (full) return;
              toggleFavourite(item.src);
            }}
            aria-label={favLabel}
          >
            <StarIcon size={16} weight={fav ? 'fill' : 'regular'} />
          </button>
        </Tooltip>
      </div>
    );
  };

  const renderMasonry = (items: GridItem[]) => {
    const [col1, col2] = buildColumns(items);
    return (
      <div className={css.masonry}>
        <div className={css.masonryCol}>{col1.map(renderItem)}</div>
        <div className={css.masonryCol}>{col2.map(renderItem)}</div>
      </div>
    );
  };

  const openView = (next: View) => {
    tilesScroll.current = gridRef.current?.scrollTop ?? 0;
    setView(next);
  };

  const renderTile = (label: string, next: View, gifId?: string, version = '200w') => (
    <button
      key={label}
      type="button"
      className={css.tile}
      data-favourites={next.kind === 'favourites'}
      onClick={() => openView(next)}
    >
      {gifId && (
        <img
          className={css.tileImg}
          src={`https://media.giphy.com/media/${gifId}/${
            autoplayGifs && !reducedMotion ? `${version}.webp` : '200w_s.gif'
          }`}
          alt=""
          loading="lazy"
          draggable={false}
          onError={(e) => {
            e.currentTarget.style.visibility = 'hidden';
          }}
          onLoad={(e) => {
            e.currentTarget.style.visibility = 'visible';
          }}
        />
      )}
      <span className={css.tileLabel}>
        {next.kind === 'trending' && <TrendUpIcon size={16} weight="bold" />}
        {next.kind === 'favourites' && <StarIcon size={16} weight="fill" />}
        {label}
      </span>
    </button>
  );

  const title =
    view.kind === 'category'
      ? view.name
      : view.kind === 'favourites'
        ? t('nav.favourites')
        : t('composer.trending');
  const trendingItems = trending.map(apiItem);
  const searchItems = results.map(apiItem);
  const favouriteItems: GridItem[] = favourites.map((url) => ({
    key: url,
    src: url,
    alt: t('composer.gif'),
    aspect: aspects[url] ?? 1,
  }));
  const displayItems =
    hasQuery || view.kind === 'category'
      ? searchItems
      : view.kind === 'trending'
        ? trendingItems
        : favouriteItems;

  return (
    <div ref={wrapRef} className={naked ? css.popoverNaked : css.popover}>
      {showTiles || hasQuery ? (
        <div className={css.searchWrap}>
          <div className={css.searchInner}>
            <input
              className={css.searchInput}
              placeholder={t('composer.searchGifs')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus={!coarse}
            />
            <button
              type="button"
              className={css.searchClearBtn}
              onClick={() => setQuery('')}
              aria-label={t('common.clear')}
              style={{ visibility: query ? 'visible' : 'hidden' }}
            >
              <XIcon size={16} />
            </button>
          </div>
        </div>
      ) : (
        <div className={css.viewHeader}>
          <button
            type="button"
            className={css.backBtn}
            onClick={() => setView({ kind: 'tiles' })}
            aria-label={t('common.back')}
            autoFocus
          >
            <ArrowLeftIcon size={16} weight="bold" />
          </button>
          <span className={css.viewTitle}>{title}</span>
        </div>
      )}
      <div ref={gridRef} className={css.gridWrap}>
        {showTiles ? (
          <div className={css.tiles}>
            {renderTile(
              t('nav.favourites'),
              { kind: 'favourites' },
              favourites[0] && giphyId(favourites[0]),
              '200w_d'
            )}
            {renderTile(t('composer.trending'), { kind: 'trending' }, trending[0]?.id, '200w_d')}
            {CATEGORIES.map(({ name, gifId }) =>
              renderTile(name, { kind: 'category', name }, gifId)
            )}
          </div>
        ) : (
          <>
            {term && searching && (
              <div className={css.loadingState}>
                <Spinner size="sm" />
              </div>
            )}
            {term && !searching && results.length === 0 && (
              <EmptyState>{t('composer.noResults')}</EmptyState>
            )}
            {!term && view.kind === 'trending' && trending.length === 0 && (
              <EmptyState>{t('composer.searchGifsHint')}</EmptyState>
            )}
            {!term && view.kind === 'favourites' && favourites.length === 0 && (
              <EmptyState>{t('composer.noFavourites')}</EmptyState>
            )}
            {displayItems.length > 0 && renderMasonry(displayItems)}
          </>
        )}
      </div>
      <div className={css.attribution}>{t('composer.poweredByGiphy')}</div>
    </div>
  );
}

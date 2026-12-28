import { useState, useEffect, useRef, useCallback, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { MediaInfo, MediaSource, WizardClient } from '@wizardchat/core';
import { useSyncState } from '@/app/data';
import { useToast } from '@/app/hooks/useToast';
import { getErrorMessage } from '@/util/error';
import { getSafeMimeType } from '@/util/safeMimeType';
import { sniffMimeType } from '@/util/sniffMimeType';
import {
  mediaDownloadPercent,
  subscribeMediaDownloads,
} from '@/app/components/DownloadRing/mediaDownloads';
import { mediaBlobCacheKey } from '@/app/components/Avatar/fetchMediaBlobUrl';
import { isDesktop, openMediaStream } from '@/bridge/desktop';
import {
  getMediaCacheKey,
  getCachedMedia,
  setCachedMedia,
  getCachedBlobUrl,
  retainBlobUrl,
} from './mediaCache';
import { isAbortError, loadMediaUrl } from './mediaQueue';
import { isInViewport, useNearViewport } from './nearViewport';
import { plainMediaUrl } from './media';
import { entryMedia, type EventEntry } from './entry';

const STALLED_AFTER_MS = 30000;
const THUMBNAIL_SIZE = 800;
// matrix-sdk's default MediaRetentionPolicy keeps files up to this size in its own media store;
// only bigger ones are worth a second copy in ours
const SDK_CACHED_MAX_BYTES = 20 * 1024 * 1024;
const LOCAL_MXC_PREFIX = 'mxc://send-queue.localhost/';

export type MediaFailure = 'load' | 'decrypt';

// Attachment decryption errors from matrix-sdk; anything else is the download itself
function isDecryptError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /decrypt|missing a hash|encrypted attachment|encryption info/i.test(message);
}

interface MediaLoad {
  key: string;
  encrypted: boolean;
  fetchBlob: () => Promise<Blob>;
}

function unlessStalled<T>(download: Promise<T>, url: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const giveUp = () => reject(new Error('Media download timed out'));
    let timer = window.setTimeout(giveUp, STALLED_AFTER_MS);
    let percent = mediaDownloadPercent(url);
    const unsubscribe = subscribeMediaDownloads(() => {
      const next = mediaDownloadPercent(url);
      if (next === percent) return;
      percent = next;
      window.clearTimeout(timer);
      timer = window.setTimeout(giveUp, STALLED_AFTER_MS);
    });
    download.then(resolve, reject).finally(() => {
      window.clearTimeout(timer);
      unsubscribe();
    });
  });
}

function toBlob(bytes: Uint8Array, mimeType: string | null | undefined): Blob {
  const type = getSafeMimeType(sniffMimeType(bytes) ?? mimeType ?? '');
  return new Blob([bytes as BlobPart], { type });
}

function encryptedLoad(
  client: WizardClient,
  source: MediaSource,
  mimeType: string | null | undefined,
  size: number | null | undefined
): MediaLoad | null {
  if (!('file' in source)) return null;
  const file = source.file as { url?: unknown; iv?: unknown } | null;
  if (!file || typeof file.url !== 'string') return null;
  const { url } = file as { url: string };
  const key = getMediaCacheKey({ url, iv: typeof file.iv === 'string' ? file.iv : '' });
  const persist =
    typeof size === 'number' && size > SDK_CACHED_MAX_BYTES && !url.startsWith(LOCAL_MXC_PREFIX);
  return {
    key,
    encrypted: true,
    fetchBlob: async () => {
      if (persist) {
        const cached = await getCachedMedia(key);
        if (cached) return new Blob([cached.data], { type: cached.mimeType });
      }
      const bytes = await unlessStalled(client.media(source), url);
      const blob = toBlob(bytes, mimeType);
      if (persist) void setCachedMedia(key, bytes.slice().buffer as ArrayBuffer, blob.type);
      return blob;
    },
  };
}

async function fetchPlain(
  client: WizardClient,
  url: string,
  mimeType: string | null | undefined,
  size?: number
): Promise<Blob> {
  const fetchOnce = () => (size ? client.media({ url }, size, size) : client.media({ url }));
  let bytes: Uint8Array;
  try {
    bytes = await fetchOnce();
  } catch {
    await new Promise((r) => setTimeout(r, 500));
    bytes = await fetchOnce();
  }
  return toBlob(bytes, mimeType);
}

function plainLoad(
  client: WizardClient,
  url: string,
  mimeType: string | null | undefined,
  thumbnail = false
): MediaLoad {
  if (!thumbnail || url.startsWith(LOCAL_MXC_PREFIX)) {
    return {
      key: mediaBlobCacheKey(url),
      encrypted: false,
      fetchBlob: () => fetchPlain(client, url, mimeType),
    };
  }
  return {
    key: mediaBlobCacheKey(url, THUMBNAIL_SIZE, THUMBNAIL_SIZE, 'scale'),
    encrypted: false,
    fetchBlob: () =>
      fetchPlain(client, url, mimeType, THUMBNAIL_SIZE).catch(() =>
        fetchPlain(client, url, mimeType)
      ),
  };
}

function sourceLoad(
  client: WizardClient,
  source: unknown,
  mimeType: string | null | undefined,
  size?: number | null,
  thumbnail = false
): MediaLoad | null {
  if (!source || typeof source !== 'object') return null;
  const url = plainMediaUrl(source as MediaInfo['source']);
  if (url) return url.startsWith('mxc://') ? plainLoad(client, url, mimeType, thumbnail) : null;
  return encryptedLoad(client, source as MediaSource, mimeType, size);
}

interface MediaLoads {
  full: MediaLoad | null;
  primary: MediaLoad | null;
  poster: MediaLoad | null;
}

function mediaLoads(
  client: WizardClient,
  type: EventEntry['content']['type'],
  media: MediaInfo | null,
  previewOnly: boolean
): MediaLoads {
  if (!media) return { full: null, primary: null, poster: null };
  const full = sourceLoad(client, media.source, media.mimetype, media.size);
  const thumb = sourceLoad(client, media.thumbnailSource, null);
  switch (type) {
    case 'image': {
      if (media.mimetype === 'image/svg+xml') return { full, primary: null, poster: null };
      if (media.isAnimated || (full && getCachedBlobUrl(full.key))) {
        return { full, primary: full, poster: null };
      }
      const primary =
        thumb ?? sourceLoad(client, media.source, media.mimetype, media.size, true) ?? full;
      return { full, primary, poster: null };
    }
    case 'sticker':
      return { full, primary: full, poster: null };
    case 'video':
      return { full, primary: previewOnly ? null : full, poster: thumb };
    case 'audio': {
      const needsWaveform = media.voice && !(media.waveform && media.waveform.length > 0);
      return { full, primary: needsWaveform && !previewOnly ? full : null, poster: null };
    }
    default:
      return { full, primary: null, poster: null };
  }
}

function useMediaSlot(
  load: MediaLoad | null,
  active: boolean,
  targetRef: RefObject<Element | null> | undefined,
  retryTick: number,
  onError: (err: unknown) => void
): { src: string | null; loading: boolean; failure: MediaFailure | null } {
  const [loaded, setLoaded] = useState<{ key: string; src: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<{ key: string; kind: MediaFailure } | null>(null);
  const failedKey = failed?.key ?? null;
  const loadRef = useRef(load);
  loadRef.current = load;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const key = load?.key ?? null;
  // Once something is shown it stays: the sender's local echo keeps its local copy when the
  // remote echo swaps the source
  const cached = !loaded && active && key ? getCachedBlobUrl(key) : null;
  const shown = loaded ?? (cached && key ? { key, src: cached } : null);
  const shownKey = shown?.key ?? null;

  useEffect(() => (shownKey ? retainBlobUrl(shownKey) : undefined), [shownKey]);

  useEffect(() => setFailed(null), [retryTick]);

  const near = useNearViewport(targetRef, active && key !== null && shown === null);

  const hasShown = shown !== null;
  useEffect(() => {
    const current = loadRef.current;
    if (!active || !near || !current || hasShown || failedKey === current.key) return;
    const controller = new AbortController();
    setLoading(true);
    loadMediaUrl(current.key, current.fetchBlob, {
      priority: isInViewport(targetRef?.current) ? 'high' : 'low',
      signal: controller.signal,
    })
      .then((src) => {
        if (!controller.signal.aborted) setLoaded({ key: current.key, src });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        const kind = current.encrypted && isDecryptError(err) ? 'decrypt' : 'load';
        setFailed({ key: current.key, kind });
        if (kind === 'decrypt') onErrorRef.current(err);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
      setLoading(false);
    };
  }, [key, active, near, hasShown, failedKey, targetRef]);

  return {
    src: shown?.src ?? null,
    loading,
    failure: failed !== null && failed.key === key ? failed.kind : null,
  };
}

// Desktop plays videos by byte range while they download instead of waiting for the whole file
function streamSource(type: EventEntry['content']['type'], media: MediaInfo | null): unknown {
  if (!isDesktop || type !== 'video' || !media?.source) return null;
  const source = media.source as { url?: unknown; file?: { url?: unknown } | null };
  const url = typeof source.url === 'string' ? source.url : source.file?.url;
  if (typeof url !== 'string' || !url.startsWith('mxc://') || url.startsWith(LOCAL_MXC_PREFIX)) {
    return null;
  }
  return media.source;
}

function useStreamUrl(
  client: WizardClient,
  source: unknown,
  mimetype: string | null | undefined,
  active: boolean,
  targetRef: RefObject<Element | null> | undefined,
  onFail: () => void
): string | null {
  const [opened, setOpened] = useState<{ key: string; url: string } | null>(null);
  const key = source ? JSON.stringify(source) : null;
  const shown = opened !== null && opened.key === key ? opened.url : null;
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const onFailRef = useRef(onFail);
  onFailRef.current = onFail;
  const near = useNearViewport(targetRef, active && key !== null && shown === null);

  useEffect(() => {
    if (!active || !near || key === null || shown !== null) return;
    let cancelled = false;
    openMediaStream(client, sourceRef.current, mimetype).then(
      (url) => {
        if (!cancelled) setOpened({ key, url });
      },
      () => {
        if (!cancelled) onFailRef.current();
      }
    );
    return () => {
      cancelled = true;
    };
  }, [client, key, mimetype, active, near, shown]);

  return shown;
}

interface MediaOptions {
  enabled?: boolean;
  showErrors?: boolean;
  /** Loading waits until this element nears the viewport; without it, loads right away */
  targetRef?: RefObject<Element | null>;
  /** Only what a reply preview shows: no video or voice message files */
  previewOnly?: boolean;
}

// The timeline shows thumbnails where there are any (the original only for animated images,
// stickers and videos); originals of everything else load on demand through requestFullRes
export function useDecryptedMedia(
  event: EventEntry,
  client: WizardClient,
  options: MediaOptions = {}
): {
  mediaSrc: string | null;
  thumbnailSrc: string | null;
  isDecrypting: boolean;
  failure: MediaFailure | null;
  retry: () => void;
  requestFullRes: () => Promise<string | null>;
  /** The streamed source failed to play: load the whole file instead */
  onMediaError: () => void;
} {
  const { enabled = true, showErrors = true, targetRef, previewOnly = false } = options;
  const { t } = useTranslation();
  const toast = useToast();
  const syncState = useSyncState();
  const [retryTick, setRetryTick] = useState(0);

  const media = entryMedia(event);
  const { full, primary, poster } = mediaLoads(client, event.content.type, media, previewOnly);

  const onError = useCallback(
    (err: unknown) => {
      if (showErrors) toast.error(t('timeline.decryptFailed', { error: getErrorMessage(err) }));
    },
    [showErrors, toast, t]
  );

  const fullKey = full?.key ?? null;
  const [cachedAtMount] = useState(() => fullKey !== null && getCachedBlobUrl(fullKey) !== null);
  const [streamFailedKey, setStreamFailedKey] = useState<string | null>(null);
  const stream =
    !previewOnly && !cachedAtMount && streamFailedKey !== fullKey
      ? streamSource(event.content.type, media)
      : null;
  const onMediaError = useCallback(() => {
    if (stream) setStreamFailedKey(fullKey);
  }, [stream, fullKey]);
  const streamSrc = useStreamUrl(client, stream, media?.mimetype, enabled, targetRef, onMediaError);

  const main = useMediaSlot(stream ? null : primary, enabled, targetRef, retryTick, onError);
  const posterSlot = useMediaSlot(poster, enabled, targetRef, retryTick, onError);

  useEffect(() => {
    if (syncState === 'running') setRetryTick((n) => n + 1);
  }, [syncState]);

  const retry = useCallback(() => setRetryTick((n) => n + 1), []);

  const fullRef = useRef(full);
  fullRef.current = full;
  const releasesRef = useRef(new Map<string, () => void>());
  useEffect(() => {
    const releases = releasesRef.current;
    return () => {
      for (const release of releases.values()) release();
      releases.clear();
    };
  }, []);

  const requestFullRes = useCallback(async (): Promise<string | null> => {
    const target = fullRef.current;
    if (!target || !fullKey) return null;
    try {
      const url = await loadMediaUrl(target.key, target.fetchBlob, { priority: 'high' });
      if (!releasesRef.current.has(target.key)) {
        releasesRef.current.set(target.key, retainBlobUrl(target.key));
      }
      return url;
    } catch (err) {
      if (target.encrypted && isDecryptError(err)) onError(err);
      return null;
    }
  }, [fullKey, onError]);

  return {
    mediaSrc: stream ? streamSrc : main.src,
    thumbnailSrc: posterSlot.src,
    isDecrypting: main.loading || posterSlot.loading,
    failure: main.failure ?? posterSlot.failure,
    retry,
    requestFullRes,
    onMediaError,
  };
}

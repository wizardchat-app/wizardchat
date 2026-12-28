import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { MediaInfo, Subscription } from '@wizardchat/core';
import { getMatrixClientOrNull } from '@/client/initMatrix';

const SHOW_AFTER_MS = 500;

const listeners = new Set<() => void>();
let percents = new Map<string, number>();
let subscription: Subscription | null = null;

export function mediaUrl(source: MediaInfo['source'] | undefined): string | null {
  const { url, file } = (source ?? {}) as { url?: unknown; file?: { url?: unknown } | null };
  const mxc = url ?? file?.url;
  return typeof mxc === 'string' ? mxc : null;
}

export function mediaDownloadPercent(url: string | null): number | null {
  return url === null ? null : (percents.get(url) ?? null);
}

export function subscribeMediaDownloads(listener: () => void): () => void {
  listeners.add(listener);
  subscription ??=
    getMatrixClientOrNull()?.watchMediaDownloads((downloads) => {
      percents = new Map(downloads.map((d) => [d.url, d.percent]));
      listeners.forEach((notify) => notify());
    }) ?? null;
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    subscription?.cancel();
    subscription = null;
    percents = new Map();
  };
}

export function useMediaDownload(source: MediaInfo['source'] | undefined): number | null {
  const url = mediaUrl(source);
  const percent = useSyncExternalStore(
    subscribeMediaDownloads,
    useCallback(() => mediaDownloadPercent(url), [url])
  );
  const running = percent !== null;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!running) return undefined;
    const timer = setTimeout(() => setSlow(true), SHOW_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [running]);
  return slow ? percent : null;
}

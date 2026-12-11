import { useEffect, useRef, useState } from 'react';
import { atom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { createYouTubePlayer } from '@/app/features/calls/watchTogether/youtube';
import * as css from './LinkPreview.css';

export const playingEmbedAtom = atom<string | null>(null);

export function youtubeStart(url: string): number {
  let value: string | null;
  try {
    const params = new URL(url).searchParams;
    value = params.get('t') ?? params.get('start');
  } catch {
    return 0;
  }
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value);
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
  if (!match) return 0;
  const [, h = '0', m = '0', s = '0'] = match;
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

export function YouTubeEmbed({ videoId, start }: { videoId: string; start: number }) {
  const { t } = useTranslation();
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<'video' | 'bridge' | null>(null);

  useEffect(() => {
    if (!host.current) return;
    const player = createYouTubePlayer(host.current, {
      videoId,
      start,
      autoplay: true,
      controls: true,
      onReady: () => {},
      onStateChange: () => {},
      onError: setError,
    });
    return () => player.destroy();
  }, [videoId, start]);

  if (error) {
    return (
      <div className={css.embedError}>
        {t(
          error === 'video'
            ? 'call.watchTogether.unavailable'
            : 'call.watchTogether.playerUnavailable'
        )}
      </div>
    );
  }
  return <div ref={host} className={css.embedPlayer} />;
}

import { useEffect, useId, useState } from 'react';
import { useAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { PlayIcon, XIcon } from '@phosphor-icons/react';
import type { MediaSource, UrlPreview, WizardClient } from '@wizardchat/core';
import { useLinkPreview } from '@/app/hooks/useLinkPreview';
import { useMediaBlobUrl } from '@/app/components/Avatar';
import { Button, IconButton } from '@/app/components/Button';
import {
  parseYouTubeId,
  youtubeConsentAtom,
} from '@/app/features/calls/watchTogether/watchTogether';
import { Tooltip } from '@/app/components/Tooltip';
import { getCachedBlobUrl, mediaSourceCacheKey, setCachedBlobUrl } from './mediaCache';
import { YouTubeEmbed, playingEmbedAtom, youtubeStart } from './YouTubeEmbed';
import * as css from './LinkPreview.css';

function usePreviewImage(client: WizardClient, preview: UrlPreview | null | undefined) {
  const source = (preview?.imageSource ?? null) as { url?: string; file?: unknown } | null;
  const plain = useMediaBlobUrl(client, source?.url ?? preview?.imageUrl ?? null);
  const encryptedKey = source?.file ? mediaSourceCacheKey(source) : null;
  const [encrypted, setEncrypted] = useState<{ key: string; src: string | null } | null>(null);

  useEffect(() => {
    if (!encryptedKey || !source) return;
    const cached = getCachedBlobUrl(encryptedKey);
    if (cached) {
      setEncrypted({ key: encryptedKey, src: cached });
      return;
    }
    let alive = true;
    client
      .media(source as MediaSource)
      .then((bytes) => {
        const blob = new Blob([bytes as BlobPart]);
        const url = URL.createObjectURL(blob);
        setCachedBlobUrl(encryptedKey, url, blob.type, blob.size);
        if (alive) setEncrypted({ key: encryptedKey, src: url });
      })
      .catch(() => {
        if (alive) setEncrypted({ key: encryptedKey, src: null });
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key identifies the source
  }, [client, encryptedKey]);

  if (encryptedKey) {
    const done = encrypted?.key === encryptedKey;
    return {
      hasImage: true,
      src: done ? (encrypted.src ?? undefined) : undefined,
      failed: done && !encrypted.src,
      refetch: () => {},
    };
  }
  return { hasImage: !!(source?.url ?? preview?.imageUrl), ...plain };
}

function siteNameOf(url: string): string | null {
  try {
    const parts = new URL(url).hostname.replace(/^www\./, '').split('.');
    return parts.length >= 2 ? parts[parts.length - 2] : parts[0];
  } catch {
    return null;
  }
}

interface LinkPreviewProps {
  client: WizardClient;
  /** Fetched from the homeserver when `preview` isn't given */
  url: string;
  preview?: UrlPreview | null;
  /** Shows the compact composer card with a remove button */
  onRemove?: () => void;
}

export function LinkPreview({ client, url, preview, onRemove }: LinkPreviewProps) {
  const { t } = useTranslation();
  const cardId = useId();
  const [playingId, setPlayingId] = useAtom(playingEmbedAtom);
  const [consent, setConsent] = useAtom(youtubeConsentAtom);
  const [asking, setAsking] = useState(false);
  const { data: fetched } = useLinkPreview(client, preview ? null : url);
  const data = preview ?? fetched;
  const image = usePreviewImage(client, data);

  if (!data?.title) return null;
  const { title, description } = data;
  const siteName = siteNameOf(data.url || url);
  const showImage = image.hasImage && !image.failed;

  if (onRemove) {
    return (
      <div className={css.composerCard}>
        {showImage &&
          (image.src ? (
            <img src={image.src} alt="" className={css.composerImage} onError={image.refetch} />
          ) : (
            <div className={css.composerImage} />
          ))}
        <div className={css.composerBody}>
          <span className={css.title}>{title}</span>
          {siteName && <span className={css.siteName}>{siteName}</span>}
        </div>
        <IconButton
          className={css.remove}
          tooltip={t('composer.removeLinkPreview')}
          aria-label={t('composer.removeLinkPreview')}
          onClick={onRemove}
        >
          <XIcon size={16} />
        </IconButton>
      </div>
    );
  }

  const videoId = showImage ? parseYouTubeId(data.url || url) : null;
  const play = () => {
    setAsking(false);
    setPlayingId(cardId);
  };

  let media = null;
  if (videoId && playingId === cardId) {
    media = (
      <div className={css.media}>
        <YouTubeEmbed videoId={videoId} start={youtubeStart(data.url || url)} />
      </div>
    );
  } else if (videoId && asking) {
    media = (
      <div className={css.consent}>
        <span className={css.title}>{t('call.watchTogether.consentTitle')}</span>
        <span className={css.consentBody}>{t('call.watchTogether.consentBody')}</span>
        <div className={css.consentActions}>
          <Button variant="secondary" size="sm" onClick={() => setAsking(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setConsent(true);
              play();
            }}
          >
            {t('timeline.playVideo')}
          </Button>
        </div>
      </div>
    );
  } else if (videoId) {
    media = (
      <div className={css.media}>
        {image.src ? (
          <img src={image.src} alt="" className={css.mediaImage} onError={image.refetch} />
        ) : (
          <div className={css.mediaImage} />
        )}
        <button
          type="button"
          className={css.play}
          aria-label={t('timeline.playVideo')}
          onClick={(e) => {
            e.stopPropagation();
            if (consent) play();
            else setAsking(true);
          }}
        >
          <PlayIcon size={24} weight="fill" />
        </button>
      </div>
    );
  } else if (showImage) {
    media = image.src ? (
      <img src={image.src} alt="" className={css.image} onError={image.refetch} />
    ) : (
      <div className={css.imagePlaceholder} />
    );
  }

  return (
    <div className={css.card}>
      {media}
      <div className={css.body}>
        <Tooltip content={url} placement="top">
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className={css.title}
            onClick={(e) => e.stopPropagation()}
          >
            {title}
          </a>
        </Tooltip>
        {description && <span className={css.description}>{description}</span>}
        {siteName && <span className={css.siteName}>{siteName}</span>}
      </div>
    </div>
  );
}

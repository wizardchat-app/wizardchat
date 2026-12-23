import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { watchRoomPills } from '../roomPills';
import { useTranslation } from 'react-i18next';
import { useAtomValue, useStore } from 'jotai';
import type {
  MediaInfo,
  RoomTimeline,
  UtdReason,
  WizardClient as MatrixClient,
} from '@wizardchat/core';
import {
  FileTextIcon,
  DownloadSimpleIcon,
  ProhibitIcon,
  LockIcon,
  ShieldCheckIcon,
  TrashIcon,
  MapPinIcon,
  ArrowsOutSimpleIcon,
  StickerIcon,
  EyeIcon,
  WarningIcon,
} from '@phosphor-icons/react';
import { FilePreviewModal, previewKind } from './FilePreview';
import { CopyButton } from '@/app/components/Button';
import { Tooltip } from '@/app/components/Tooltip';
import { highlightQuery } from '@/app/hooks/useSearch';
import { isDesktop } from '@/bridge/desktop';
import { useRoom } from '@/app/data';
import {
  renderTextContent,
  isRenderedEmojiOnly,
  getMediaCaption,
  textRenderContent,
} from './textContent';
import { getMediaAnimates } from './media';
import { MediaSpoiler } from './MediaSpoiler';
import type { MediaCover } from './MediaSpoiler';
import { AnimatedImage } from './AnimatedImage';
import {
  largeEmojiAtom,
  linkPreviewsAtom,
  prettifyLinksAtom,
  sessionVerificationAtom,
} from '@/app/store/atoms';
import { AudioFilePlayer } from '@/app/components/AudioFilePlayer/AudioFilePlayer';
import { VoiceMessagePlayer } from '@/app/components/VoiceMessagePlayer/VoiceMessagePlayer';
import { pauseOtherPlayback } from '@/app/hooks/useAudioPlayback';
import { PollViewer } from './PollViewer';
import { LinkPreview } from './LinkPreview';
import { extractFirstUrl } from '@/util/extractFirstUrl';
import { linkPreviewSource } from '@/util/linkPreviewSource';
import { formatFileSize } from '@/util/format';
import { fetchMediaBlobUrl } from '@/app/components/Avatar';
import { mediaLabel, type EventEntry } from './entry';
import type { MediaFailure } from './encryption';
import { GalleryContent } from './GalleryGrid';
import { useRoomMediaViewer } from './RoomMediaViewer';
import { blurhashDataUrl } from '@/util/blurhash';

import * as css from '../Timeline.css';
import * as headerCss from '../RoomHeader.css';

function blurBackground(url: string): React.CSSProperties {
  return { backgroundImage: `url(${url})`, backgroundSize: '100% 100%' };
}

function parseGeoUri(uri: string | undefined): { lat: number; lon: number } | null {
  if (!uri) return null;
  const m = /^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(uri);
  if (!m) return null;
  const lat = Number.parseFloat(m[1]);
  const lon = Number.parseFloat(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon };
}

function renderRichTextHtml(
  content: Record<string, unknown>,
  myId: string,
  prettifyLinks: boolean
): string {
  // The sanitizer drops mxc:// sources, so move them aside first; RichHtml loads them through the
  // core (authenticated media)
  const formattedBody = content.formatted_body;
  const renderContent =
    typeof formattedBody === 'string' && formattedBody.includes('mxc://')
      ? {
          ...content,
          formatted_body: formattedBody.replace(
            /(<img\b[^>]*?)\ssrc=(["'])(mxc:\/\/[^"']+)\2/gi,
            '$1 data-media-mxc="$3"'
          ),
        }
      : content;
  return renderTextContent(renderContent, myId, prettifyLinks);
}

type RichSegment =
  | { type: 'html'; html: string }
  | { type: 'code'; element: HTMLElement }
  | { type: 'spoiler'; index: number; element: HTMLElement };

type RichEntry =
  | { kind: 'html'; html: string }
  | { kind: 'code'; element: HTMLElement }
  | { kind: 'spoiler'; index: number; element: HTMLElement };

function escapeHtmlText(text: string): string {
  return text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
}

function serializeOpenTag(el: HTMLElement): string {
  let out = `<${el.tagName.toLowerCase()}`;
  for (const attr of Array.from(el.attributes)) {
    out += ` ${attr.name}="${attr.value.replace(/"/g, '&quot;')}"`;
  }
  return `${out}>`;
}

function splitRichHtml(html: string): RichSegment[] {
  if (!html.includes('<pre') && !html.includes('data-mx-spoiler')) {
    return [{ type: 'html', html }];
  }
  const div = document.createElement('div');
  div.innerHTML = html;
  const out: RichEntry[] = [];
  const pushHtml = (chunk: string) => {
    const last = out[out.length - 1];
    if (last && last.kind === 'html') last.html += chunk;
    else out.push({ kind: 'html', html: chunk });
  };
  let spoilerIndex = 0;
  const walkChildren = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        pushHtml(escapeHtmlText(child.nodeValue ?? ''));
        continue;
      }
      const el = child as HTMLElement;
      if (el.tagName === 'PRE') {
        out.push({ kind: 'code', element: el });
        continue;
      }
      if (el.hasAttribute('data-mx-spoiler')) {
        out.push({ kind: 'spoiler', index: spoilerIndex++, element: el });
        continue;
      }
      if (el.querySelector('pre, [data-mx-spoiler]')) {
        pushHtml(serializeOpenTag(el));
        walkChildren(el);
        pushHtml(`</${el.tagName.toLowerCase()}>`);
      } else {
        pushHtml(el.outerHTML);
      }
    }
  };
  walkChildren(div);
  return out.map((e) =>
    e.kind === 'html'
      ? { type: 'html', html: e.html }
      : e.kind === 'code'
        ? { type: 'code', element: e.element }
        : { type: 'spoiler', index: e.index, element: e.element }
  );
}

function CodeBlock({ element }: { element: HTMLElement }) {
  const codeEl = element.querySelector('code');
  const text = codeEl?.textContent ?? element.textContent ?? '';
  const codeHtml = codeEl?.innerHTML ?? element.innerHTML;
  return (
    <div className={css.codeBlock}>
      <div className={css.codeBlockHeader}>
        <span className={css.codeBlockLabel}>code</span>
        <CopyButton text={text} className={css.codeCopyBtn} />
      </div>
      <pre dangerouslySetInnerHTML={{ __html: codeHtml }} />
    </div>
  );
}

function Spoiler({
  element,
  revealed,
  onReveal,
}: {
  element: HTMLElement;
  revealed: boolean;
  onReveal: () => void;
}) {
  const { t } = useTranslation();
  const reason = element.getAttribute('data-mx-spoiler');
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onReveal();
    }
  };
  return (
    <>
      {reason && <span className="spoiler-reason">{`(${reason})`}</span>}
      <span
        data-mx-spoiler={reason ?? ''}
        data-mx-spoiler-revealed={revealed ? 'true' : undefined}
        role="button"
        tabIndex={0}
        aria-label={revealed ? undefined : t('timeline.containsASpoilerTap')}
        onClick={onReveal}
        onKeyDown={handleKeyDown}
        dangerouslySetInnerHTML={{ __html: element.innerHTML }}
      />
    </>
  );
}

interface RichHtmlProps {
  html: string;
  className?: string;
  client?: MatrixClient | null;
  onClick?: (e: React.MouseEvent) => void;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  revealedSpoilers: ReadonlySet<number>;
  onRevealSpoiler: (index: number) => void;
}

function RichHtml({
  html,
  className,
  client,
  onClick,
  onKeyDown,
  revealedSpoilers,
  onRevealSpoiler,
}: RichHtmlProps) {
  const segments = useMemo(() => splitRichHtml(html), [html]);
  const wrapRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const root = wrapRef.current;
    if (!root || !client) return;

    for (const img of root.querySelectorAll<HTMLImageElement>('img')) {
      if (img.dataset.mediaLoadHooked === 'done') continue;
      img.dataset.mediaLoadHooked = 'done';
      if (img.complete && img.naturalWidth > 0) {
        img.dataset.mediaLoaded = 'true';
      } else {
        img.addEventListener('load', () => {
          img.dataset.mediaLoaded = 'true';
        });
      }
    }

    const pending = root.querySelectorAll<HTMLImageElement>('img[data-media-mxc]:not([src])');
    for (const img of pending) {
      if (img.dataset.mediaMxcDone === 'done') continue;
      img.dataset.mediaMxcDone = 'done';
      const mxc = img.dataset.mediaMxc;
      if (!mxc) continue;
      fetchMediaBlobUrl(mxc, client)
        .then((url) => {
          if (url && url.startsWith('blob:') && img.isConnected) {
            img.src = url;
          }
        })
        .catch(() => {
          // Keep the placeholder glyph instead of showing a broken image.
        });
    }
  }, [html, client, revealedSpoilers]);

  const store = useStore();
  useEffect(() => {
    const root = wrapRef.current;
    return root ? watchRoomPills(root, store) : undefined;
  }, [html, revealedSpoilers, store]);

  return (
    <span
      ref={wrapRef}
      dir="auto"
      className={className ? `${css.bidiText} ${className}` : css.bidiText}
      onClick={onClick}
      onKeyDown={onKeyDown}
    >
      {segments.map((seg, i) => {
        if (seg.type === 'html') {
          return (
            <span
              key={i}
              className={css.richHtmlSegment}
              dangerouslySetInnerHTML={{ __html: seg.html }}
            />
          );
        }
        if (seg.type === 'code') {
          return <CodeBlock key={i} element={seg.element} />;
        }
        return (
          <Spoiler
            key={i}
            element={seg.element}
            revealed={revealedSpoilers.has(seg.index)}
            onReveal={() => onRevealSpoiler(seg.index)}
          />
        );
      })}
    </span>
  );
}

interface MediaSkeletonProps {
  className: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
}

function MediaSkeleton({ className, style, children }: MediaSkeletonProps) {
  return (
    <div className={className} style={style}>
      {children}
    </div>
  );
}

function decryptionFailureKey(reason: UtdReason | null, sessionVerified: boolean): string {
  switch (reason) {
    case 'withheldForUnverifiedOrInsecureDevice':
      return 'timeline.decryptUnverifiedSession';
    case 'withheldBySender':
      return 'timeline.decryptWithheld';
    case 'malformed':
      return 'timeline.decryptMalformed';
    case 'unsignedDevice':
    case 'unknownDevice':
      return 'timeline.decryptUnverifiedSender';
    case 'verificationViolation':
      return 'timeline.decryptSenderIdentityReset';
    case 'sentBeforeWeJoined':
      return 'timeline.decryptBeforeJoined';
    case 'historicalMessageAndDeviceIsUnverified':
      return 'timeline.decryptHistoryVerify';
    case 'historicalMessageAndBackupIsDisabled':
      return 'timeline.decryptHistoryNoKey';
    case 'unknown':
      return sessionVerified
        ? 'timeline.decryptWaitingForKey'
        : 'timeline.decryptUnverifiedSession';
    default:
      return 'timeline.couldNotDecrypt';
  }
}

function MediaError({
  failure,
  onRetry,
  inBox = false,
}: {
  failure: MediaFailure;
  onRetry?: () => void;
  inBox?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <span className={inBox ? css.mediaBoxError : css.mediaError}>
      {failure === 'decrypt' ? <LockIcon size={16} /> : <WarningIcon size={16} />}
      <span>
        {failure === 'decrypt' ? t('timeline.mediaDecryptFailed') : t('timeline.mediaLoadFailed')}
      </span>
      {onRetry && (
        <button type="button" className={css.sendRetryBtn} onClick={onRetry}>
          {t('common.retry')}
        </button>
      )}
    </span>
  );
}

interface StickerBoxProps {
  src: string | null;
  alt: string;
  mimeType?: string;
  isAnimated: boolean;
  mediaFailure: MediaFailure | null;
  onRetryMedia?: () => void;
  width?: number | null;
  height?: number | null;
  requestFullRes?: () => Promise<string | null>;
}

function StickerBox({
  src,
  alt,
  mimeType,
  isAnimated,
  mediaFailure,
  onRetryMedia,
  width,
  height,
  requestFullRes,
}: StickerBoxProps) {
  const [measured, setMeasured] = useState<{ src: string; w: number; h: number } | null>(null);
  const infoW = typeof width === 'number' && width > 0 ? width : undefined;
  const infoH = typeof height === 'number' && height > 0 ? height : undefined;
  const current = measured?.src === src ? measured : undefined;
  const w = infoW ?? current?.w;
  const h = infoH ?? current?.h;
  const boxStyle = w && h ? { aspectRatio: `${w} / ${h}` } : { aspectRatio: '1 / 1' };

  return (
    <div className={css.stickerBox} style={boxStyle}>
      {src ? (
        <AnimatedImage
          src={src}
          alt={alt}
          mimeType={mimeType}
          className={css.mediaFill}
          wrapperClassName={css.mediaBoxFillWrap}
          isAnimated={isAnimated}
          requestFullRes={requestFullRes}
          onLoad={
            infoW && infoH
              ? undefined
              : (img) => {
                  if (img.naturalWidth > 0 && img.naturalHeight > 0 && src) {
                    setMeasured({ src, w: img.naturalWidth, h: img.naturalHeight });
                  }
                }
          }
        />
      ) : mediaFailure ? (
        <MediaError failure={mediaFailure} onRetry={onRetryMedia} inBox />
      ) : (
        <div className={css.mediaBoxPulse}>
          <StickerIcon size={32} className={css.stickerPulseGlyph} />
        </div>
      )}
    </div>
  );
}

interface MessageContentProps {
  event: EventEntry;
  client: MatrixClient;
  timeline?: RoomTimeline | null;
  mediaSrc: string | null;
  thumbnailSrc?: string | null;
  isDecrypting: boolean;
  mediaFailure: MediaFailure | null;
  onRetryMedia?: () => void;
  onMediaError?: () => void;
  isRedacted: boolean;
  isEventDecrypting: boolean;
  isUndecryptable: boolean;
  searchQuery: string;
  myId: string;
  senderName: string;
  onMediaClick?: (src: string, type?: 'image' | 'video', opts?: { currentTime?: number }) => void;
  roomId?: string;
  onMentionClick?: (userId: string, rect: DOMRect) => void;
  optimisticBody?: string | null;
  requestFullRes?: () => Promise<string | null>;
  mediaCover?: MediaCover | null;
  onRevealMedia?: () => void;
  hideCaption?: boolean;
}

export function MessageContent({
  event,
  client,
  timeline = null,
  mediaSrc,
  thumbnailSrc = null,
  isDecrypting,
  mediaFailure,
  onRetryMedia,
  onMediaError,
  isRedacted,
  isEventDecrypting,
  isUndecryptable,
  searchQuery,
  myId,
  senderName,
  onMediaClick,
  onMentionClick,
  roomId,
  optimisticBody = null,
  requestFullRes,
  mediaCover = null,
  onRevealMedia,
  hideCaption = false,
}: MessageContentProps) {
  const { t } = useTranslation();
  const prettifyLinks = useAtomValue(prettifyLinksAtom);
  const linkPreviews = useAtomValue(linkPreviewsAtom);
  const largeEmoji = useAtomValue(largeEmojiAtom);
  const sessionVerified = useAtomValue(sessionVerificationAtom).status !== 'unverified';
  const room = useRoom(roomId);

  const handleContentClick = useCallback(
    (e: React.MouseEvent) => {
      const pill = (e.target as HTMLElement).closest('.mention-pill');
      if (pill && onMentionClick) {
        const userId = pill.getAttribute('data-user-id');
        if (userId) {
          onMentionClick(userId, pill.getBoundingClientRect());
        }
      }
    },
    [onMentionClick]
  );

  const handleContentKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const pill = (e.target as HTMLElement).closest('.mention-pill');
      if (!pill || !onMentionClick) return;
      e.preventDefault();
      const userId = pill.getAttribute('data-user-id');
      if (userId) {
        onMentionClick(userId, pill.getBoundingClientRect());
      }
    },
    [onMentionClick]
  );

  const mediaViewer = useRoomMediaViewer();
  const openMedia = useCallback(
    (src: string, type?: 'image' | 'video', opts?: { currentTime?: number }) => {
      if (mediaViewer?.open(event.id, { initialTime: opts?.currentTime })) return;
      onMediaClick?.(src, type, opts);
    },
    [mediaViewer, event.id, onMediaClick]
  );

  const videoRef = useRef<HTMLVideoElement>(null);
  const [mediaReadyAtMount] = useState(() => mediaSrc !== null);
  const [playWhenLoaded, setPlayWhenLoaded] = useState(false);
  const [revealedSpoilers, setRevealedSpoilers] = useState<ReadonlySet<number>>(() => new Set());
  const [previewOpen, setPreviewOpen] = useState(false);
  const handleRevealSpoiler = useCallback((index: number) => {
    setRevealedSpoilers((prev) => new Set(prev).add(index));
  }, []);

  const renderCaptionHtml = useCallback(
    (media: MediaInfo): string | undefined => {
      if (hideCaption) return undefined;
      const caption = getMediaCaption(media);
      if (caption === undefined) return undefined;
      const captionContent: Record<string, unknown> = media.captionHtml
        ? { body: caption, format: 'org.matrix.custom.html', formatted_body: media.captionHtml }
        : { body: caption };
      return renderRichTextHtml(captionContent, myId, prettifyLinks);
    },
    [myId, prettifyLinks, hideCaption]
  );

  if (isRedacted) {
    const isUserDeleted =
      event.content.type === 'redacted' ? event.content.by === event.sender : true;
    return (
      <span className={css.redactedMsg}>
        {isUserDeleted ? <TrashIcon size={16} /> : <ProhibitIcon size={16} />}{' '}
        {t('timeline.messageDeleted')}
      </span>
    );
  }

  if (isUndecryptable || event.content.type === 'unableToDecrypt') {
    const reason = event.content.type === 'unableToDecrypt' ? event.content.reason : null;
    return (
      <span className={css.redactedMsg}>
        <LockIcon size={16} /> {t(decryptionFailureKey(reason, sessionVerified))}
      </span>
    );
  }

  if (isEventDecrypting) {
    return (
      <span className={css.redactedMsg}>
        <LockIcon size={16} /> {t('timeline.decrypting')}
      </span>
    );
  }

  const content = event.content;

  if (content.type === 'poll') {
    return <PollViewer event={event} timeline={timeline} />;
  }

  if (content.type === 'verificationRequest') {
    return (
      <span className={css.redactedMsg}>
        <ShieldCheckIcon size={16} /> {t('timeline.verificationRequest')}
      </span>
    );
  }

  if (content.type === 'sticker') {
    const { media } = content;
    return (
      <StickerBox
        src={mediaSrc}
        alt={content.body || 'sticker'}
        mimeType={media.mimetype ?? undefined}
        mediaFailure={mediaFailure}
        onRetryMedia={onRetryMedia}
        isAnimated={getMediaAnimates(media)}
        width={media.width}
        height={media.height}
        requestFullRes={requestFullRes}
      />
    );
  }

  if (content.type === 'image') {
    const { media } = content;
    const body = mediaLabel(media);

    // File types that should not be rendered inline (SVG, TIFF, etc.)
    const mimetype = media.mimetype ?? '';
    const noInline = ['image/svg+xml'];
    if (noInline.includes(mimetype)) {
      return <span>{body || 'file'}</span>;
    }

    const isCovered = mediaCover != null;
    const src = isCovered ? null : mediaSrc;

    const imgW = media.width;
    const imgH = media.height;
    const hasDimensions =
      typeof imgW === 'number' && typeof imgH === 'number' && imgW > 0 && imgH > 0;
    // Reserve a fixed box from the event metadata so the layout never changes
    // while the media bytes are fetched, decrypted or loaded.
    const boxStyle = hasDimensions ? { aspectRatio: `${imgW} / ${imgH}` } : { height: 200 };
    const blur = blurhashDataUrl(media.blurhash);
    const blurStyle = blur ? { ...boxStyle, ...blurBackground(blur) } : boxStyle;

    const captionHtml = renderCaptionHtml(media);
    const mediaEl = isCovered ? (
      <div className={css.mediaBox} style={boxStyle}>
        <MediaSpoiler
          label={mediaCover?.label}
          reason={mediaCover?.reason}
          onReveal={() => onRevealMedia?.()}
        />
      </div>
    ) : src ? (
      <div className={css.mediaBox} style={hasDimensions ? blurStyle : boxStyle}>
        <AnimatedImage
          src={src}
          alt={body || 'image'}
          mimeType={mimetype}
          className={[css.mediaFill, css.mediaClickable, mediaReadyAtMount ? null : css.mediaFadeIn]
            .filter(Boolean)
            .join(' ')}
          wrapperClassName={css.mediaBoxFillWrap}
          isAnimated={getMediaAnimates(media)}
          onClick={() => openMedia(src)}
          requestFullRes={requestFullRes}
        />
      </div>
    ) : mediaFailure ? (
      <div className={css.mediaBox} style={boxStyle}>
        <MediaError failure={mediaFailure} onRetry={onRetryMedia} inBox />
      </div>
    ) : (
      <div className={css.mediaBox} style={blurStyle}>
        {!blur && <div className={css.mediaBoxPulse} />}
      </div>
    );
    return captionHtml ? (
      <div className={css.mediaWrap}>
        {mediaEl}
        <RichHtml
          html={captionHtml}
          client={client}
          className={css.mediaCaption}
          onClick={handleContentClick}
          onKeyDown={handleContentKeyDown}
          revealedSpoilers={revealedSpoilers}
          onRevealSpoiler={handleRevealSpoiler}
        />
      </div>
    ) : (
      mediaEl
    );
  }

  if (content.type === 'audio') {
    const { media } = content;
    const durationMs = media.durationMs ?? undefined;
    const waveform = media.waveform ?? undefined;
    const isVoiceMessage = media.voice || media.waveform !== null;
    if (isDecrypting) {
      return isVoiceMessage ? (
        <MediaSkeleton className={css.msgAudioSkeleton} />
      ) : (
        <MediaSkeleton className={css.fileSkeleton}>
          <FileTextIcon size={20} />
        </MediaSkeleton>
      );
    }
    if (mediaFailure) return <MediaError failure={mediaFailure} onRetry={onRetryMedia} />;
    if (isVoiceMessage) {
      return (
        <VoiceMessagePlayer
          entryId={event.id}
          eventId={event.eventId}
          src={mediaSrc}
          loadSrc={requestFullRes}
          waveform={waveform}
          durationMs={durationMs}
        />
      );
    }
    const fileName = mediaLabel(media) || t('timeline.audioFile');
    const size = typeof media.size === 'number' && media.size >= 0 ? media.size : undefined;
    return (
      <AudioFilePlayer
        entryId={event.id}
        eventId={event.eventId}
        src={mediaSrc}
        loadSrc={requestFullRes}
        fileName={fileName}
        size={size}
        durationMs={durationMs}
      />
    );
  }

  if (content.type === 'video') {
    const { media } = content;
    const body = mediaLabel(media);
    const isCovered = mediaCover != null;
    const src = isCovered ? null : mediaSrc;
    const vidW = media.width;
    const vidH = media.height;
    const hasDimensions =
      typeof vidW === 'number' && typeof vidH === 'number' && vidW > 0 && vidH > 0;
    const boxStyle = hasDimensions ? { aspectRatio: `${vidW} / ${vidH}` } : { height: 200 };
    const blur = blurhashDataUrl(media.blurhash);
    const blurStyle = blur ? { ...boxStyle, ...blurBackground(blur) } : boxStyle;
    const captionHtml = renderCaptionHtml(media);
    const mediaEl = isCovered ? (
      <div className={css.mediaBox} style={boxStyle}>
        <MediaSpoiler
          label={mediaCover?.label}
          reason={mediaCover?.reason}
          onReveal={() => onRevealMedia?.()}
        />
      </div>
    ) : src || thumbnailSrc ? (
      <div className={css.mediaBox} style={boxStyle}>
        <video
          key={src ? 'loaded' : 'loading'}
          ref={videoRef}
          src={src ?? undefined}
          poster={thumbnailSrc ?? undefined}
          controls
          playsInline
          autoPlay={!!src && playWhenLoaded}
          onPlay={(e) => {
            pauseOtherPlayback(e.currentTarget);
            if (!src) setPlayWhenLoaded(true);
          }}
          onPause={src ? undefined : () => setPlayWhenLoaded(false)}
          onError={src ? onMediaError : undefined}
          className={css.mediaFill}
        />
        {src && (!isDesktop || !document.fullscreenEnabled) && (
          <button
            type="button"
            className={css.videoExpandBtn}
            onClick={(e) => {
              e.stopPropagation();
              videoRef.current?.pause();
              openMedia(src, 'video', {
                currentTime: videoRef.current?.currentTime ?? 0,
              });
            }}
            aria-label={body || 'video'}
          >
            <ArrowsOutSimpleIcon size={16} weight="bold" />
          </button>
        )}
      </div>
    ) : mediaFailure ? (
      <div className={css.mediaBox} style={boxStyle}>
        <MediaError failure={mediaFailure} onRetry={onRetryMedia} inBox />
      </div>
    ) : (
      <div className={css.mediaBox} style={blurStyle}>
        {!blur && <div className={css.mediaBoxPulse} />}
      </div>
    );
    return captionHtml ? (
      <div className={css.mediaWrap}>
        {mediaEl}
        <RichHtml
          html={captionHtml}
          client={client}
          className={css.mediaCaption}
          onClick={handleContentClick}
          onKeyDown={handleContentKeyDown}
          revealedSpoilers={revealedSpoilers}
          onRevealSpoiler={handleRevealSpoiler}
        />
      </div>
    ) : (
      mediaEl
    );
  }

  if (content.type === 'file') {
    const { media } = content;
    const filename = media.filename || 'file';
    const captionHtml = renderCaptionHtml(media);
    const size = typeof media.size === 'number' && media.size >= 0 ? media.size : undefined;
    const kind = previewKind(filename, media.mimetype);
    const handleDownload = () => {
      void requestFullRes?.().then((url) => {
        if (!url) return;
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.click();
      });
    };
    const mediaEl = (
      <div className={css.fileCard}>
        <span className={css.fileIcon}>
          <FileTextIcon size={20} />
        </span>
        <span className={css.fileInfo}>
          <Tooltip content={filename} multiline>
            <span className={css.fileName}>{filename}</span>
          </Tooltip>
          {size !== undefined && <span className={css.fileSize}>{formatFileSize(size)}</span>}
        </span>
        {kind && (
          <Tooltip content={t('timeline.preview')}>
            <button
              type="button"
              className={css.fileDownload}
              aria-label={t('timeline.preview')}
              onClick={() => setPreviewOpen(true)}
            >
              <EyeIcon size={16} />
            </button>
          </Tooltip>
        )}
        <Tooltip content={t('common.download')}>
          <button
            type="button"
            className={css.fileDownload}
            aria-label={t('common.download')}
            onClick={handleDownload}
          >
            <DownloadSimpleIcon size={16} />
          </button>
        </Tooltip>
        {kind && previewOpen && requestFullRes && (
          <FilePreviewModal
            load={requestFullRes}
            filename={filename}
            kind={kind}
            onClose={() => setPreviewOpen(false)}
          />
        )}
      </div>
    );
    return captionHtml ? (
      <div className={css.mediaWrap}>
        {mediaEl}
        <RichHtml
          html={captionHtml}
          client={client}
          className={css.mediaCaption}
          onClick={handleContentClick}
          onKeyDown={handleContentKeyDown}
          revealedSpoilers={revealedSpoilers}
          onRevealSpoiler={handleRevealSpoiler}
        />
      </div>
    ) : (
      mediaEl
    );
  }

  if (content.type === 'location') {
    const geo = parseGeoUri(content.geoUri);
    const label = content.description;
    return (
      <span className={css.locationMsg}>
        <MapPinIcon size={16} weight="fill" />
        <span>{label ?? t('timeline.locationShared')}</span>
        {geo && (
          <a
            href={`https://www.openstreetmap.org/?mlat=${geo.lat}&mlon=${geo.lon}#map=16/${geo.lat}/${geo.lon}`}
            target="_blank"
            rel="noopener noreferrer"
            className={css.locationLink}
          >
            {t('timeline.openInOpenStreetMap')}
          </a>
        )}
      </span>
    );
  }

  if (content.type === 'gallery') {
    return (
      <GalleryContent
        event={event}
        client={client}
        senderName={senderName}
        mediaCover={mediaCover}
        onRevealMedia={onRevealMedia}
        renderEntry={(entry, media) => (
          <MessageContent
            event={entry}
            client={client}
            timeline={timeline}
            mediaSrc={media?.mediaSrc ?? null}
            thumbnailSrc={media?.thumbnailSrc ?? null}
            isDecrypting={media?.isDecrypting ?? false}
            mediaFailure={media?.mediaFailure ?? null}
            onRetryMedia={media?.onRetryMedia}
            onMediaError={media?.onMediaError}
            requestFullRes={media?.requestFullRes}
            isRedacted={false}
            isEventDecrypting={false}
            isUndecryptable={false}
            searchQuery={searchQuery}
            myId={myId}
            senderName={senderName}
            roomId={roomId}
            onMentionClick={onMentionClick}
            mediaCover={mediaCover}
            onRevealMedia={onRevealMedia}
          />
        )}
      />
    );
  }

  if (content.type !== 'text' && content.type !== 'notice' && content.type !== 'emote') {
    return null;
  }

  // When an edit is in-flight, use the optimistic body instead of the core content
  const textBody = optimisticBody ?? content.body;
  const textHtml = optimisticBody !== null ? null : content.html;
  const textContent = textRenderContent(textBody, textHtml);

  if (content.type === 'emote') {
    const html = renderRichTextHtml(textContent, myId, prettifyLinks);
    return (
      <em className={css.emoteMsg} dir="auto">
        * {senderName}{' '}
        <RichHtml
          html={html}
          client={client}
          onClick={handleContentClick}
          onKeyDown={handleContentKeyDown}
          revealedSpoilers={revealedSpoilers}
          onRevealSpoiler={handleRevealSpoiler}
        />
      </em>
    );
  }

  if (content.type === 'notice') {
    const html = renderRichTextHtml(textContent, myId, prettifyLinks);
    return (
      <RichHtml
        html={html}
        client={client}
        className={css.noticeMsg}
        onClick={handleContentClick}
        onKeyDown={handleContentKeyDown}
        revealedSpoilers={revealedSpoilers}
        onRevealSpoiler={handleRevealSpoiler}
      />
    );
  }

  const masked = optimisticBody === null ? content.masked : null;
  const body = masked ?? textBody;
  if (searchQuery && body) {
    const parts = highlightQuery(body, searchQuery);
    return (
      <span dir="auto" className={css.bidiText}>
        {parts.map((p, i) =>
          p.highlighted ? (
            <mark key={i} className={headerCss.searchHighlight}>
              {p.text}
            </mark>
          ) : (
            <span key={i}>{p.text}</span>
          )
        )}
      </span>
    );
  }

  const html = renderRichTextHtml(textContent, myId, prettifyLinks);
  const previewSource = linkPreviewSource(
    linkPreviews,
    roomId ? room?.isEncrypted : undefined,
    optimisticBody === null ? event.linkPreviews : null,
    masked !== null ? extractFirstUrl(masked) : extractFirstUrl(textBody, textHtml ?? undefined)
  );
  const emojiOnlyMsg = largeEmoji && isRenderedEmojiOnly(html);

  return (
    <div style={{ display: 'block' }}>
      <RichHtml
        html={html}
        client={client}
        className={emojiOnlyMsg ? css.emojiOnly : undefined}
        onClick={handleContentClick}
        onKeyDown={handleContentKeyDown}
        revealedSpoilers={revealedSpoilers}
        onRevealSpoiler={handleRevealSpoiler}
      />
      {previewSource &&
        ('preview' in previewSource ? (
          <LinkPreview
            client={client}
            url={previewSource.preview.url}
            preview={previewSource.preview}
          />
        ) : (
          <LinkPreview client={client} url={previewSource.fetch} />
        ))}
    </div>
  );
}

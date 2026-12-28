import type { ReactNode } from 'react';
import type { MediaInfo } from '@wizardchat/core';
import { Spinner } from '@/app/components/Spinner';
import { useMediaDownload } from './mediaDownloads';
import * as css from './DownloadRing.css';

type Size = 'sm' | 'lg';
type Tone = 'accent' | 'inverse';

const SIZES: Record<Size, { box: number; stroke: number }> = {
  sm: { box: 16, stroke: 2 },
  lg: { box: 32, stroke: 3 },
};

interface DownloadRingProps {
  source: MediaInfo['source'] | undefined;
  size?: Size;
  tone?: Tone;
  children?: ReactNode;
}

export function DownloadRing({
  source,
  size = 'sm',
  tone = 'accent',
  children = null,
}: DownloadRingProps) {
  const percent = useMediaDownload(source);
  return percent === null ? children : <Ring percent={percent} size={size} tone={tone} />;
}

export function DownloadOverlay({ source }: { source: MediaInfo['source'] | undefined }) {
  const percent = useMediaDownload(source);
  if (percent === null) return null;
  return (
    <span className={css.overlay}>
      <Ring percent={percent} size="lg" tone="inverse" />
    </span>
  );
}

function Ring({ percent, size, tone }: { percent: number; size: Size; tone: Tone }) {
  // Everything arrived, but it's still being decrypted
  if (percent >= 100) return <Spinner size={size} tone={tone} />;
  const { box, stroke } = SIZES[size];
  const radius = (box - stroke) / 2;
  const circle = { cx: box / 2, cy: box / 2, r: radius, fill: 'none', strokeWidth: stroke };
  return (
    <svg
      width={box}
      height={box}
      className={`${css.ring} ${css.tones[tone]}`}
      stroke="currentColor"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <circle {...circle} className={css.track} />
      <circle
        {...circle}
        className={css.fill}
        strokeLinecap="round"
        pathLength={100}
        strokeDasharray={100}
        strokeDashoffset={100 - percent}
      />
    </svg>
  );
}

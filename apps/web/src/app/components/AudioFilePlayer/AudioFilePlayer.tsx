import { PlayIcon, PauseIcon } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import type { MediaInfo } from '@wizardchat/core';
import { DownloadRing } from '@/app/components/DownloadRing';
import { Tooltip } from '@/app/components/Tooltip';
import { useAudioPlayback, type AudioSource } from '@/app/hooks/useAudioPlayback';
import { formatFileSize } from '@/util/format';
import * as css from './AudioFilePlayer.css';
import { inlineRatio } from '@/i18n/direction';

interface Props extends AudioSource {
  fileName: string;
  size?: number;
  source: MediaInfo['source'];
}

function formatTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '--:--';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function AudioFilePlayer({ fileName, size, source, ...audio }: Props) {
  const { t } = useTranslation();
  const playback = useAudioPlayback(audio);
  const { playing, loading, currentTime, toggle } = playback;
  const duration = playback.duration ?? 0;

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    playback.seek(inlineRatio(e.clientX, e.currentTarget.getBoundingClientRect()) * duration);
  };
  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  return (
    <div className={css.card}>
      <button
        type="button"
        className={css.playBtn}
        onClick={toggle}
        aria-busy={loading}
        aria-label={playing ? t('common.pause') : t('common.play')}
      >
        {playing ? (
          <PauseIcon size={16} weight="fill" />
        ) : (
          <DownloadRing source={source}>
            <PlayIcon size={16} weight="fill" />
          </DownloadRing>
        )}
      </button>

      <div className={css.body}>
        <div className={css.titleRow}>
          <Tooltip content={fileName} multiline>
            <span className={css.name}>{fileName}</span>
          </Tooltip>
          {size !== undefined && <span className={css.size}>{formatFileSize(size)}</span>}
        </div>
        <div className={css.timelineRow}>
          <div className={css.timeline} onClick={handleSeek}>
            <div className={css.timelineFill} style={{ width: `${progress * 100}%` }} />
          </div>
          <span className={css.time}>
            {duration > 0 ? formatTime(playing ? duration - currentTime : duration) : '--:--'}
          </span>
        </div>
      </div>
    </div>
  );
}

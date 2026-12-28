import { useEffect, useState } from 'react';
import { PlayIcon, PauseIcon } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import type { MediaInfo } from '@wizardchat/core';
import { DownloadRing } from '@/app/components/DownloadRing';
import { vars } from '@/theme/vars.css';
import { useAudioPlayback, type AudioSource } from '@/app/hooks/useAudioPlayback';
import { Waveform } from '../Waveform/Waveform';
import * as css from './VoiceMessagePlayer.css';
import { inlineRatio } from '@/i18n/direction';

interface Props extends AudioSource {
  waveform?: number[];
  source: MediaInfo['source'];
}

function normalizeWaveform(values: number[]): number[] {
  const max = values.reduce((m, v) => Math.max(m, v), 0);
  return max > 1 ? values.map((v) => Math.min(1, v / 1024)) : values;
}

function formatTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '--:--';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

async function extractWaveform(src: string, bars = 60): Promise<number[]> {
  const ctx = new AudioContext();
  const res = await fetch(src);
  const buffer = await res.arrayBuffer();
  const audio = await ctx.decodeAudioData(buffer);
  ctx.close();

  const pcm = audio.getChannelData(0);
  const samplesPerBar = Math.floor(pcm.length / bars);
  const result: number[] = [];

  for (let i = 0; i < bars; i++) {
    const start = i * samplesPerBar;
    const end = start + samplesPerBar;
    let sumSq = 0;
    let count = 0;
    for (let j = start; j < end && j < pcm.length; j++) {
      sumSq += pcm[j] * pcm[j];
      count++;
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    result.push(Math.min(rms * 4, 1));
  }

  return result;
}

export function VoiceMessagePlayer({ waveform: waveformProp, source, ...audio }: Props) {
  const { t } = useTranslation();
  const {
    src: loadedSrc,
    playing,
    loading,
    currentTime,
    duration,
    toggle,
    seek,
  } = useAudioPlayback(audio);
  const [waveformData, setWaveformData] = useState<number[]>(() =>
    waveformProp && waveformProp.length > 0 ? normalizeWaveform(waveformProp) : []
  );
  const progress = duration && duration > 0 ? currentTime / duration : 0;
  const effectiveSrc = audio.src ?? loadedSrc;

  useEffect(() => {
    if (waveformProp && waveformProp.length > 0) {
      setWaveformData(normalizeWaveform(waveformProp));
      return;
    }
    if (!effectiveSrc) return;
    let cancelled = false;
    extractWaveform(effectiveSrc).then((data) => {
      if (!cancelled) setWaveformData(data);
    });
    return () => {
      cancelled = true;
    };
  }, [effectiveSrc, waveformProp]);

  const handleWaveformClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!duration || duration <= 0) return;
    seek(inlineRatio(e.clientX, e.currentTarget.getBoundingClientRect()) * duration);
  };

  const remaining = duration !== null ? duration - currentTime : 0;

  return (
    <div className={css.player}>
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

      <div className={css.waveformWrap} onClick={handleWaveformClick}>
        {waveformData.length > 0 ? (
          <Waveform
            data={waveformData}
            height={32}
            progress={progress}
            color={`rgba(${vars.color.accentRgb}, 0.2)`}
            progressColor={vars.color.accent}
          />
        ) : (
          <div className={css.waveformLoading} />
        )}
      </div>

      <span className={css.time}>
        {duration !== null ? formatTime(playing ? remaining : duration) : '--:--'}
      </span>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { useAtom, useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import {
  PauseIcon,
  PlayIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SpeakerHighIcon,
  SpeakerLowIcon,
  SpeakerXIcon,
} from '@phosphor-icons/react';
import { Tooltip } from '@/app/components/Tooltip';
import { Popover } from '@/app/components/Popover';
import { useProfile } from '@/app/data';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import {
  expectedPosition,
  formatPlaybackTime,
  watchDurationAtom,
  watchVolumeAtom,
  type WatchActions,
  type WatchState,
} from './watchTogether';
import * as css from './WatchTile.css';

const RESTART_THRESHOLD_S = 3;
const TICK_MS = 250;

function usePosition(state: WatchState): number {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!state.playing) return;
    const timer = setInterval(() => tick((n) => n + 1), TICK_MS);
    return () => clearInterval(timer);
  }, [state.playing]);
  return expectedPosition(state);
}

function Seek({ state, actions }: { state: WatchState; actions: WatchActions }) {
  const { t } = useTranslation();
  const duration = useAtomValue(watchDurationAtom);
  const live = usePosition(state);
  const [drag, setDrag] = useState<number | null>(null);
  const known = duration > 0;
  const position = drag ?? (known ? Math.min(live, duration) : live);
  const percent = known ? (position / duration) * 100 : 0;

  const commit = () => {
    if (drag === null) return;
    actions.update({ position: drag });
    setDrag(null);
  };

  return (
    <>
      <input
        type="range"
        className={css.seek}
        min={0}
        max={known ? duration : 1}
        step={1}
        value={known ? position : 0}
        disabled={!known}
        style={{ '--progress': `${percent}%` } as React.CSSProperties}
        onChange={(e) => setDrag(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        aria-label={t('call.watchTogether.seek')}
        aria-valuetext={`${formatPlaybackTime(position)} / ${formatPlaybackTime(duration)}`}
      />
      <span className={css.time}>
        {formatPlaybackTime(position)}
        {known && <span className={css.timeTotal}> / {formatPlaybackTime(duration)}</span>}
      </span>
    </>
  );
}

const VOLUME_CLOSE_DELAY_MS = 200;
const VOLUME_WHEEL_STEP = 5;

function Volume() {
  const { t } = useTranslation();
  const [{ volume, muted }, setVolume] = useAtom(watchVolumeAtom);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const silent = muted || volume === 0;
  const Icon = silent ? SpeakerXIcon : volume < 50 ? SpeakerLowIcon : SpeakerHighIcon;
  const label = silent ? t('call.watchTogether.unmute') : t('call.watchTogether.mute');
  const shown = muted ? 0 : volume;

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  const show = () => {
    window.clearTimeout(closeTimer.current);
    setOpen(true);
  };
  const hide = () => {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setOpen(false), VOLUME_CLOSE_DELAY_MS);
  };
  const onWheel = (e: React.WheelEvent) => {
    const step = e.deltaY < 0 ? VOLUME_WHEEL_STEP : -VOLUME_WHEEL_STEP;
    setVolume({ volume: Math.max(0, Math.min(100, shown + step)), muted: false });
  };

  return (
    <>
      <span
        ref={anchorRef}
        className={css.volume}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onWheel={onWheel}
      >
        <button
          type="button"
          className={css.controlButton}
          onClick={() =>
            setVolume((prev) =>
              prev.volume === 0 ? { volume: 50, muted: false } : { ...prev, muted: !prev.muted }
            )
          }
          aria-label={label}
        >
          <Icon size={18} />
        </button>
      </span>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchorRef}
        placement="top"
        role="dialog"
        className={css.volumePopover}
      >
        <div
          className={css.volumePanel}
          onMouseEnter={show}
          onMouseLeave={hide}
          onFocus={show}
          onBlur={hide}
          onWheel={onWheel}
        >
          <input
            type="range"
            className={css.volumeSlider}
            min={0}
            max={100}
            step={1}
            value={shown}
            style={{ '--progress': `${shown}%` } as React.CSSProperties}
            onChange={(e) => setVolume({ volume: Number(e.target.value), muted: false })}
            aria-label={t('call.watchTogether.volume')}
            aria-orientation="vertical"
          />
        </div>
      </Popover>
    </>
  );
}

function Waiting({ userId }: { userId: string }) {
  const { t } = useTranslation();
  const { data } = useProfile(userId);
  return (
    <span className={css.waiting}>
      {t('call.watchTogether.waitingFor', { name: data?.displayName || userId })}
    </span>
  );
}

export function PlayPauseButton({
  state,
  actions,
  className,
  size = 20,
}: {
  state: WatchState;
  actions: WatchActions;
  className: string;
  size?: number;
}) {
  const { t } = useTranslation();
  const label = state.playing ? t('call.watchTogether.pause') : t('call.watchTogether.play');
  return (
    <Tooltip content={label}>
      <button
        type="button"
        className={className}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          actions.update({ playing: !state.playing });
        }}
        aria-label={label}
      >
        {state.playing ? (
          <PauseIcon size={size} weight="fill" />
        ) : (
          <PlayIcon size={size} weight="fill" />
        )}
      </button>
    </Tooltip>
  );
}

export function WatchControls({ state, actions }: { state: WatchState; actions: WatchActions }) {
  const { t } = useTranslation();
  const myId = getMatrixClientOrNull()?.userId() ?? '';
  const previous = state.history[0];
  const restart = expectedPosition(state) > RESTART_THRESHOLD_S;
  const waitingFor = state.waitingFor && state.waitingFor !== myId ? state.waitingFor : null;

  return (
    <div className={css.controls}>
      <Tooltip content={t('call.watchTogether.previous')}>
        <button
          type="button"
          className={css.controlButton}
          onClick={() =>
            restart || !previous ? actions.update({ position: 0 }) : actions.playNow(previous)
          }
          aria-label={t('call.watchTogether.previous')}
        >
          <SkipBackIcon size={18} weight="fill" />
        </button>
      </Tooltip>
      <PlayPauseButton state={state} actions={actions} className={css.playButton} />
      <Tooltip content={t('call.watchTogether.next')}>
        <button
          type="button"
          className={css.controlButton}
          onClick={actions.skip}
          disabled={state.queue.length === 0}
          aria-label={t('call.watchTogether.next')}
        >
          <SkipForwardIcon size={18} weight="fill" />
        </button>
      </Tooltip>
      <Seek state={state} actions={actions} />
      {waitingFor && <Waiting userId={waitingFor} />}
      <Volume />
    </div>
  );
}

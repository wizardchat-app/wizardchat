import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { retainCachedBlobUrl } from '@/app/features/timeline/message/mediaCache';

interface AudioPlaybackState {
  src: string | null;
  playing: boolean;
  loading: boolean;
  currentTime: number;
  duration: number | null;
}

const IDLE: AudioPlaybackState = {
  src: null,
  playing: false,
  loading: false,
  currentTime: 0,
  duration: null,
};

let current: { pause: () => void } | null = null;

export function pausePlayback(): void {
  current?.pause();
  current = null;
}

export function pauseOtherPlayback(player: { pause: () => void }): void {
  if (current !== player) pausePlayback();
  current = player;
}

class AudioPlayback {
  rows = 0;
  private audio = new Audio();
  private state = IDLE;
  private listeners = new Set<() => void>();
  private releaseBlob: (() => void) | null = null;
  private loadId = 0;

  constructor(public key: string) {
    const { audio } = this;
    audio.preload = 'metadata';
    const onDuration = () => {
      if (isFinite(audio.duration) && audio.duration > 0) this.update({ duration: audio.duration });
    };
    audio.addEventListener('loadedmetadata', onDuration);
    audio.addEventListener('durationchange', onDuration);
    audio.addEventListener('timeupdate', () => {
      if (!audio.ended) this.update({ currentTime: audio.currentTime });
    });
    audio.addEventListener('ended', () => this.update({ playing: false, currentTime: 0 }));
    audio.addEventListener('play', () => {
      if (audio.paused) return;
      pauseOtherPlayback(this);
      this.update({ playing: true });
    });
    audio.addEventListener('pause', () => this.update({ playing: false }));
  }

  get idle(): boolean {
    return !this.state.loading && !this.state.playing && this.state.currentTime === 0;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = () => this.state;

  open(src: string): void {
    if (this.state.src === src) return;
    this.releaseBlob?.();
    this.releaseBlob = retainCachedBlobUrl(src);
    this.audio.src = src;
    this.update({ src });
  }

  toggle(loadSrc?: () => Promise<string | null>): void {
    if (this.state.src) {
      if (this.audio.paused) this.play();
      else this.audio.pause();
      return;
    }
    if (!loadSrc || this.state.loading) return;
    pauseOtherPlayback(this);
    const id = ++this.loadId;
    this.update({ loading: true });
    void loadSrc()
      .catch(() => null)
      .then((src) => {
        if (id !== this.loadId) return;
        this.update({ loading: false });
        if (!src) return;
        this.open(src);
        this.play();
      });
  }

  seek(time: number): void {
    this.audio.currentTime = time;
    this.update({ currentTime: this.audio.currentTime });
  }

  pause(): void {
    this.loadId++;
    this.audio.pause();
    this.update({ loading: false });
  }

  stop(): void {
    this.pause();
    this.audio.removeAttribute('src');
    this.releaseBlob?.();
    this.releaseBlob = null;
    this.update(IDLE);
  }

  private play(): void {
    this.audio.play().catch(() => {});
  }

  private update(patch: Partial<AudioPlaybackState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
}

/** The audio of an open room. It lives here because the timeline drops rows that scroll away. */
export class AudioPlaybacks {
  private items = new Map<string, AudioPlayback>();

  get(entryId: string, eventId: string | null): AudioPlayback {
    const galleryIndex = /#\d+$/.exec(entryId)?.[0] ?? '';
    const key = eventId ? eventId + galleryIndex : entryId;
    let playback = this.items.get(key);
    if (!playback) {
      // While it was still sending, the message had no event ID
      playback = this.items.get(entryId) ?? new AudioPlayback(key);
      this.items.delete(entryId);
      playback.key = key;
      this.items.set(key, playback);
    }
    return playback;
  }

  attach(playback: AudioPlayback): () => void {
    this.items.set(playback.key, playback);
    playback.rows++;
    return () => {
      playback.rows--;
      this.stopWhere((item) => item.rows === 0 && item.idle);
    };
  }

  stopDeleted(isDeleted: (eventId: string) => boolean): void {
    this.stopWhere((item) => isDeleted(item.key.replace(/#\d+$/, '')));
  }

  stopAll(): void {
    this.stopWhere(() => true);
  }

  private stopWhere(matches: (playback: AudioPlayback) => boolean): void {
    for (const playback of Array.from(this.items.values())) {
      if (!matches(playback)) continue;
      this.items.delete(playback.key);
      playback.stop();
    }
  }
}

export const AudioPlaybacksContext = createContext<AudioPlaybacks | null>(null);

export interface AudioSource {
  entryId: string;
  eventId: string | null;
  src: string | null;
  loadSrc?: () => Promise<string | null>;
  durationMs?: number;
}

export function useAudioPlayback({ entryId, eventId, src, loadSrc, durationMs }: AudioSource) {
  const shared = useContext(AudioPlaybacksContext);
  const [own] = useState(() => new AudioPlaybacks());
  const playback = (shared ?? own).get(entryId, eventId);
  const state = useSyncExternalStore(playback.subscribe, playback.getState);

  useEffect(() => (shared ?? own).attach(playback), [shared, own, playback]);
  useEffect(() => () => own.stopAll(), [own]);
  useEffect(() => {
    if (src && (playback.idle || !playback.getState().src)) playback.open(src);
  }, [playback, src]);

  const duration =
    state.duration ?? (durationMs !== undefined && durationMs > 0 ? durationMs / 1000 : null);
  return {
    ...state,
    duration,
    toggle: () => playback.toggle(loadSrc),
    seek: (time: number) => playback.seek(time),
  };
}

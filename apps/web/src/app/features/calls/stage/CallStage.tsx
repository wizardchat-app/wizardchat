import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  DotsThreeIcon,
  LockKeyIcon,
  EyeIcon,
  EyeSlashIcon,
  HandIcon,
  MicrophoneSlashIcon,
  MonitorIcon,
  PhoneIcon,
  CaretDownIcon,
  CaretUpIcon,
  UsersThreeIcon,
} from '@phosphor-icons/react';
import type { CallMedia, CallParticipant, RingState, TrackHandle } from '@/call/media';
import { useClient, useMembers, useRoom } from '@/app/data';
import { isDmRoom } from '@/util/matrix';
import { Avatar } from '@/app/components/Avatar';
import { useBannerGradient } from '@/app/hooks/useBannerGradient';
import { Tooltip } from '@/app/components/Tooltip';
import { LiveBadge } from '@/app/components/LiveBadge';
import { Spinner } from '@/app/components/Spinner';
import {
  callEffectiveViewAtom,
  callUiAtom,
  callSessionAtom,
  callPanelAtom,
  showNonVideoParticipantsAtom,
  showOwnScreenShareAtom,
} from '@/app/store/atoms/call';
import { themeAtom } from '@/app/store/atoms/settings';
import { buildCallBackground } from '@/app/features/calls/callBackground';
import { shownParticipants, useCallSnapshot } from './useCallSnapshot';
import {
  StreamCallMenu,
  StreamQualityMenu,
  UserCallMenu,
  type UserMenuAnchor,
} from './UserCallMenu';
import { useDismiss } from './useDismiss';
import { useStreamStats } from './useStreamStats';
import { SoundboardPanel } from './SoundboardPanel';
import { useSoundboardEnabled } from '@/app/features/soundboard/useSoundboardEnabled';
import { useMemberLookup, type MemberInfo } from '../useMemberLookup';
import {
  watchActionsAtom,
  watchStateAtom,
  watchingVideoIdAtom,
  watchInviteHiddenAtom,
  watchFocusRequestAtom,
  watchFocusedAtom,
} from '../watchTogether/watchTogether';
import { WATCH_TILE_KEY, WatchSlot } from '../watchTogether/WatchStage';
import * as css from './CallStage.css';

function VideoTrack({
  track,
  mirror,
  contain,
  onRatio,
}: {
  track: TrackHandle;
  mirror: boolean;
  contain: boolean;
  onRatio?: (ratio: number | null) => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [ratio, setRatio] = useState(() => {
    const { width, height } = track.mediaStreamTrack.getSettings();
    return width && height ? width / height : null;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      if (el.videoHeight) setRatio(el.videoWidth / el.videoHeight);
    };
    el.addEventListener('resize', measure);
    return () => el.removeEventListener('resize', measure);
  }, []);
  useLayoutEffect(() => {
    onRatio?.(ratio);
    return () => onRatio?.(null);
  }, [ratio, onRatio]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  // Filling a wide tile would cut away most of a portrait video
  const whole = contain || (ratio !== null && ratio < 1);
  const className = [css.video, whole ? css.videoContain : '', mirror ? css.mirrored : '']
    .filter(Boolean)
    .join(' ');
  return <video ref={ref} className={className} autoPlay playsInline muted />;
}

interface ParticipantTile {
  kind: 'participant';
  key: string;
  participant: CallParticipant;
  screen: boolean;
}

interface WatchTile {
  kind: 'watch';
  key: typeof WATCH_TILE_KEY;
}

type StageTile = ParticipantTile | WatchTile;

function UserBackdrop({ name, mxc, id }: { name: string; mxc: string | null; id: string }) {
  const gradient = useBannerGradient(useClient(), mxc, name, id);
  return <span className={css.backdrop} style={{ backgroundImage: gradient }} />;
}

/** The user's other devices in the call are named as such */
function participantInfo(
  participant: CallParticipant,
  lookup: (userId: string) => MemberInfo,
  myId: string | null,
  t: TFunction
): MemberInfo {
  const info = lookup(participant.userId);
  if (participant.isLocal || participant.userId !== myId) return info;
  return { ...info, name: t('call.ownOtherDevice', { name: info.name }) };
}

function Tile({
  tile,
  lookup,
  focused,
  compact,
  onSelect,
  onMenu,
  onWatch,
  onRatio,
}: {
  tile: ParticipantTile;
  lookup: (userId: string) => MemberInfo;
  focused?: boolean;
  compact?: boolean;
  onSelect?: () => void;
  onMenu?: (x: number, y: number) => void;
  onWatch?: () => void;
  onRatio?: (ratio: number | null) => void;
}) {
  const showOwnScreen = useAtomValue(showOwnScreenShareAtom);
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const client = useClient();
  const { participant, screen } = tile;
  const { name, avatarUrl: mxc } = participantInfo(participant, lookup, client.userId(), t);
  const previewHidden = screen && participant.isLocal && !showOwnScreen;
  const unwatched = screen && !participant.watchingScreen;
  const track = screen ? participant.screen : participant.camera;
  const speaking = !screen && participant.speaking;
  const soundboard = screen ? null : participant.soundboard;
  const flash =
    soundboard ?? (participant.reaction ? { emoji: participant.reaction, key: 0 } : null);
  const videoHidden = !screen && participant.cameraHidden;
  const sendingFps = useCallSnapshot()?.screenShareFps ?? 30;
  const streamStats = useStreamStats(track, screen && !compact && !unwatched, sendingFps);
  const qualityRef = useRef<HTMLButtonElement>(null);
  const [qualityOpen, setQualityOpen] = useState(false);
  const closeQuality = useCallback(() => setQualityOpen(false), []);

  const classes = [
    css.tile,
    screen ? css.tileScreen : '',
    soundboard ? css.tileSoundboard : speaking ? css.tileSpeaking : '',
    focused ? css.tileFocused : '',
    onSelect ? css.tileClickable : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={ref}
      className={classes}
      onClick={onSelect}
      role={onSelect ? 'button' : undefined}
      tabIndex={onSelect ? 0 : undefined}
      onKeyDown={(e) => {
        if (onSelect && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onSelect();
        }
      }}
      onContextMenu={
        onMenu
          ? (e) => {
              e.preventDefault();
              onMenu(e.clientX, e.clientY);
            }
          : undefined
      }
    >
      {(!screen || unwatched) && <UserBackdrop name={name} mxc={mxc} id={participant.userId} />}
      {unwatched ? (
        <span className={css.watchOverlay}>
          {onWatch && (
            <button
              type="button"
              className={css.watchBtn}
              onClick={(e) => {
                e.stopPropagation();
                onWatch();
              }}
            >
              <EyeIcon size={16} weight="bold" />
              {t('call.watchStream')}
            </button>
          )}
        </span>
      ) : previewHidden ? (
        <span className={css.previewHidden}>{t('call.ownScreenHidden')}</span>
      ) : track ? (
        <VideoTrack
          track={track}
          mirror={participant.isLocal && !screen}
          contain={screen || !!focused}
          onRatio={onRatio}
        />
      ) : (
        !screen && (
          <span className={participant.connected ? css.avatar : `${css.avatar} ${css.connecting}`}>
            <Avatar
              name={name}
              id={participant.userId}
              mxcUrl={mxc}
              client={client}
              size={compact ? 'lg' : 'xl'}
              placeholder="logo"
            />
          </span>
        )
      )}
      {screen && (
        <span className={css.liveRow}>
          <LiveBadge />
          {streamStats &&
            (participant.isLocal ? (
              <button
                ref={qualityRef}
                type="button"
                className={css.qualityChipButton}
                aria-haspopup="menu"
                aria-expanded={qualityOpen}
                onClick={(e) => {
                  e.stopPropagation();
                  setQualityOpen((open) => !open);
                }}
              >
                {t('call.streamQuality', { height: streamStats.height, fps: streamStats.fps })}
                <CaretDownIcon size={12} weight="bold" />
              </button>
            ) : (
              <span className={css.viewersChip}>
                {t('call.streamQuality', { height: streamStats.height, fps: streamStats.fps })}
              </span>
            ))}
          {qualityOpen && <StreamQualityMenu anchorRef={qualityRef} onClose={closeQuality} />}
          {participant.isLocal && participant.screenWatchers.length > 0 && (
            <Tooltip content={participant.screenWatchers.map((uid) => lookup(uid).name).join(', ')}>
              <span
                className={css.viewersChip}
                aria-label={t('call.streamViewers', { count: participant.screenWatchers.length })}
              >
                <EyeIcon size={12} weight="bold" />
                {participant.screenWatchers.length}
              </span>
            </Tooltip>
          )}
        </span>
      )}
      {!screen && participant.handRaised && (
        <span className={css.badge} title={t('call.handRaised')}>
          ✋
        </span>
      )}
      {!screen && flash && (
        <span key={`${flash.emoji}${flash.key}`} className={css.reaction}>
          {flash.emoji}
        </span>
      )}
      {participant.keyMissing && (
        <Tooltip
          content={t(participant.isLocal ? 'call.keyMissingSelfHint' : 'call.keyMissingHint')}
          multiline
        >
          <span className={css.keyMissing} role="status">
            <LockKeyIcon size={12} weight="bold" />
            {t('call.keyMissing')}
          </span>
        </Tooltip>
      )}
      {videoHidden && (
        <Tooltip content={t('call.videoHiddenForYou')}>
          <span className={css.videoHiddenBadge} aria-label={t('call.videoHiddenForYou')}>
            <EyeSlashIcon size={16} weight="bold" />
          </span>
        </Tooltip>
      )}
      {onMenu && (
        <button
          type="button"
          className={videoHidden ? css.tileMenuBtnShifted : css.tileMenuBtn}
          aria-label={t('common.more')}
          aria-haspopup="menu"
          onClick={(e) => {
            e.stopPropagation();
            const rect = e.currentTarget.getBoundingClientRect();
            onMenu(rect.right, rect.bottom + 4);
          }}
        >
          <DotsThreeIcon size={20} weight="bold" />
        </button>
      )}
      <span className={css.label}>
        {screen && <MonitorIcon size={12} weight="fill" />}
        {!screen && participant.audioMuted && (
          <MicrophoneSlashIcon size={12} weight="fill" className={css.mutedIcon} />
        )}
        <span className={css.labelName}>{name}</span>
        {!screen && !participant.connected && (
          <Spinner size="xs" tone="inverse" role="status" aria-label={t('call.statusConnecting')} />
        )}
      </span>
    </div>
  );
}

function AvatarBubble({
  participant,
  lookup,
  onMenu,
}: {
  participant: CallParticipant;
  lookup: (userId: string) => MemberInfo;
  onMenu: (x: number, y: number) => void;
}) {
  const { t } = useTranslation();
  const client = useClient();
  const { name, avatarUrl } = participantInfo(participant, lookup, client.userId(), t);
  return (
    <div
      className={css.bubble}
      title={name}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(e.clientX, e.clientY);
      }}
    >
      <span
        className={[
          participant.soundboard
            ? css.bubbleRingSoundboard
            : participant.speaking
              ? css.bubbleRingSpeaking
              : css.bubbleRing,
          participant.connected ? '' : css.connecting,
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <Avatar
          name={name}
          id={participant.userId}
          mxcUrl={avatarUrl}
          client={client}
          size="fill"
          placeholder="logo"
        />
      </span>
      {!participant.connected && (
        <span
          className={css.bubbleConnecting}
          role="status"
          aria-label={t('call.statusConnecting')}
        >
          <Spinner size="xs" tone="inverse" />
        </span>
      )}
      {participant.audioMuted && (
        <span className={css.bubbleMuted} aria-label={t('call.mute')}>
          <MicrophoneSlashIcon size={16} weight="fill" />
        </span>
      )}
      {participant.handRaised && (
        <span className={css.bubbleHand} title={t('call.handRaised')}>
          ✋
        </span>
      )}
      {(participant.soundboard || participant.reaction) && (
        <span
          key={
            participant.soundboard
              ? `${participant.soundboard.emoji}${participant.soundboard.key}`
              : participant.reaction
          }
          className={css.bubbleReaction}
        >
          {participant.soundboard?.emoji ?? participant.reaction}
        </span>
      )}
    </div>
  );
}

function CallingView({
  roomId,
  lookup,
  ring,
  compact,
  onRingAgain,
}: {
  roomId: string;
  lookup: (userId: string) => MemberInfo;
  ring: RingState;
  compact: boolean;
  onRingAgain: () => void;
}) {
  const { t } = useTranslation();
  const client = useClient();
  const { data: members } = useMembers(roomId);
  const room = useRoom(roomId);
  const myId = client.userId();
  const self = myId ? { ...lookup(myId), id: myId } : null;
  // A group rings everyone in it, so it shows the room instead of one person
  const group = !!room && !isDmRoom(room);
  const targetId = members?.find((m) => m.userId !== myId)?.userId ?? null;
  const target = group
    ? { name: room.name ?? '', avatarUrl: room.avatarUrl, id: roomId }
    : targetId
      ? { ...lookup(targetId), id: targetId }
      : null;
  const targetName = target?.name ?? '';
  const bubble = (
    member: { name: string; avatarUrl: string | null; id: string } | null,
    pulsing: boolean
  ) => (
    <span
      className={[css.bubbleRing, compact ? css.bubbleRingSmall : '', pulsing ? css.ringPulse : '']
        .filter(Boolean)
        .join(' ')}
    >
      <Avatar
        name={member?.name ?? ''}
        id={member?.id}
        mxcUrl={member?.avatarUrl ?? null}
        client={client}
        size="fill"
        placeholder="logo"
      />
    </span>
  );
  const status =
    ring === 'ringing'
      ? t('call.calling', { name: targetName })
      : ring === 'declined'
        ? group
          ? t('call.event.declined')
          : t('call.declined', { name: targetName })
        : t('call.event.unanswered');

  return (
    <div className={css.calling}>
      <div className={css.callingRow}>
        {!compact && bubble(self, false)}
        {target && bubble(target, ring === 'ringing')}
      </div>
      <span className={css.callingStatus} aria-live="polite">
        {status}
      </span>
      {ring !== 'ringing' && !compact && (
        <button type="button" className={css.watchBtn} onClick={onRingAgain}>
          <PhoneIcon size={16} weight="bold" />
          {t('call.ringAgain')}
        </button>
      )}
    </div>
  );
}

const TILE_ASPECT = 16 / 9;
const GRID_GAP = 8;

function useGridLayout(count: number) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  let best = { columns: 1, width: 0 };
  for (let columns = 1; columns <= Math.max(count, 1); columns++) {
    const rows = Math.ceil(count / columns);
    const byWidth = (size.width - GRID_GAP * (columns - 1)) / columns;
    const byHeight = ((size.height - GRID_GAP * (rows - 1)) / rows) * TILE_ASPECT;
    const width = Math.floor(Math.min(byWidth, byHeight));
    if (width > best.width) best = { columns, width };
  }
  return { ref: setElement, columns: best.columns, tileWidth: Math.max(best.width, 0) };
}

const REACTIONS: { emoji: string; name: string }[] = [
  { emoji: '👍', name: 'thumbsup' },
  { emoji: '👏', name: 'clap' },
  { emoji: '😂', name: 'laugh' },
  { emoji: '❤️', name: 'heart' },
  { emoji: '🎉', name: 'party' },
  { emoji: '😮', name: 'surprised' },
  { emoji: '🤔', name: 'thinking' },
  { emoji: '👎', name: 'thumbsdown' },
];

function ReactionsPanel({
  session,
  handRaised,
  onClose,
}: {
  session: CallMedia;
  handRaised: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, onClose);
  const handLabel = handRaised ? t('call.lowerHand') : t('call.raiseHand');
  return (
    <div ref={ref} className={css.panel}>
      <div className={css.reactionRow}>
        <Tooltip content={handLabel}>
          <button
            type="button"
            className={handRaised ? css.handBtnActive : css.handBtn}
            aria-pressed={handRaised}
            aria-label={handLabel}
            onClick={() => void session.setHandRaised(!handRaised)}
          >
            <HandIcon size={20} weight={handRaised ? 'fill' : 'regular'} />
          </button>
        </Tooltip>
        <span className={css.reactionDivider} aria-hidden />
        {REACTIONS.map((r) => (
          <button
            key={r.name}
            type="button"
            className={css.reactionBtn}
            aria-label={r.name}
            onClick={() => void session.sendReaction(r.emoji, r.name)}
          >
            {r.emoji}
          </button>
        ))}
      </div>
    </div>
  );
}

export function CallStage() {
  const { t } = useTranslation();
  const session = useAtomValue(callSessionAtom);
  const snapshot = useCallSnapshot();
  const [ui, setUi] = useAtom(callUiAtom);
  const view = useAtomValue(callEffectiveViewAtom);
  const theme = useAtomValue(themeAtom);
  const [panel, setPanel] = useAtom(callPanelAtom);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [userMenu, setUserMenu] = useState<UserMenuAnchor | null>(null);
  const closePanel = useCallback(() => setPanel(null), [setPanel]);
  const closeUserMenu = useCallback(() => setUserMenu(null), []);
  const roomId = session?.roomId ?? null;
  const soundboardEnabled = useSoundboardEnabled(roomId);
  const lookup = useMemberLookup(roomId);
  const client = useClient();
  const background = buildCallBackground(theme);

  const watch = useAtomValue(watchStateAtom);
  const watchActions = useAtomValue(watchActionsAtom);
  const watchingVideoId = useAtomValue(watchingVideoIdAtom);
  const inviteHidden = useAtomValue(watchInviteHiddenAtom);
  const watchingNow = !!watch && !!watchActions && watchingVideoId === watch.videoId;
  const watchActive = !!watch && !!watchActions && (watchingNow || !inviteHidden);
  const [showNonVideo, setShowNonVideo] = useAtom(showNonVideoParticipantsAtom);
  const hasVideo = watchActive || !!snapshot?.participants.some((p) => p.camera || p.screenShared);
  useEffect(() => {
    if (!hasVideo && !showNonVideo) setShowNonVideo(true);
  }, [hasVideo, showNonVideo, setShowNonVideo]);
  const tiles = useMemo<StageTile[]>(() => {
    const list: StageTile[] = [];
    if (watchActive) list.push({ kind: 'watch', key: WATCH_TILE_KEY });
    for (const p of shownParticipants(snapshot)) {
      if (showNonVideo || p.camera) {
        list.push({ kind: 'participant', key: p.identity, participant: p, screen: false });
      }
    }
    for (const p of shownParticipants(snapshot)) {
      if (p.screenShared) {
        list.push({
          kind: 'participant',
          key: `${p.identity}:screen`,
          participant: p,
          screen: true,
        });
      }
    }
    return list;
  }, [snapshot, showNonVideo, watchActive]);

  useEffect(() => {
    if (!watchingNow) return;
    setFocusedKey(WATCH_TILE_KEY);
    setUi((prev) => (prev.isSpotlight ? prev : { ...prev, isSpotlight: true }));
  }, [watchingNow, watchingVideoId, setUi]);

  const focusRequest = useAtomValue(watchFocusRequestAtom);
  useEffect(() => {
    if (!focusRequest) return;
    setFocusedKey(WATCH_TILE_KEY);
    setUi((prev) => (prev.isSpotlight ? prev : { ...prev, isSpotlight: true }));
  }, [focusRequest, setUi]);

  const [focusedRatio, setFocusedRatio] = useState<number | null>(null);
  const compact = view === 'tile';
  const docked = view === 'docked';
  const gridTiles = tiles.filter((tile) => tile.kind !== 'watch');
  const stageView = compact || ui.isSpotlight || (watchActive && gridTiles.length === 0);
  const grid = useGridLayout(gridTiles.length);

  const people = tiles.filter((tile): tile is ParticipantTile => tile.kind === 'participant');
  const watchTile = tiles.find((tile) => tile.kind === 'watch');
  const focused =
    (compact && watchingNow ? watchTile : undefined) ??
    tiles.find((tile) => tile.key === focusedKey) ??
    people.find((tile) => tile.screen) ??
    people.find((tile) => tile.participant.speaking && !tile.participant.isLocal) ??
    people.find((tile) => !tile.participant.isLocal) ??
    tiles[0];
  const watchFocused = stageView && focused?.kind === 'watch';
  const setWatchFocused = useSetAtom(watchFocusedAtom);
  useEffect(() => {
    setWatchFocused(watchFocused);
    return () => setWatchFocused(false);
  }, [watchFocused, setWatchFocused]);

  if (!session || !snapshot || !roomId) return null;
  const own = snapshot.participants.find((p) => p.isLocal);
  const style = { backgroundColor: background.base, backgroundImage: background.glow };

  const select = (key: string) => {
    if (stageView && focused?.key === key) {
      setFocusedKey(null);
      setUi((prev) => ({ ...prev, isSpotlight: false }));
    } else {
      setFocusedKey(key);
      setUi((prev) => ({ ...prev, isSpotlight: true }));
    }
  };

  const watchFor = (tile: ParticipantTile) =>
    tile.screen && !tile.participant.watchingScreen
      ? () => {
          session.setWatchingScreen(tile.participant.identity, true);
          setFocusedKey(tile.key);
          setUi((prev) => ({ ...prev, isSpotlight: true }));
        }
      : undefined;

  const openMenu = (tile: ParticipantTile) => (x: number, y: number) =>
    setUserMenu({
      userId: tile.participant.userId,
      screen: tile.screen,
      local: tile.participant.isLocal,
      participantId: tile.participant.identity,
      x,
      y,
    });

  const myId = client.userId();
  const alone = !shownParticipants(snapshot).some((p) => p.userId !== myId);
  const watchStartedBy = watch
    ? (lookup(watch.startedBy).member?.displayName ?? watch.startedBy)
    : '';
  const nameOf = (userId: string) => lookup(userId).member?.displayName ?? userId;
  const showMini = watchActive && !compact && !docked && !watchFocused;
  const focusWatch = () => {
    setFocusedKey(WATCH_TILE_KEY);
    setUi((prev) => ({ ...prev, isSpotlight: true }));
  };

  const renderTile = (
    tile: StageTile,
    opts: {
      focused?: boolean;
      compact?: boolean;
      onSelect?: () => void;
      menu?: boolean;
    }
  ) =>
    tile.kind === 'watch' ? (
      <WatchSlot
        startedByName={watchStartedBy}
        nameOf={nameOf}
        variant={opts.compact ? 'compact' : 'main'}
      />
    ) : (
      <Tile
        tile={tile}
        lookup={lookup}
        focused={opts.focused}
        compact={opts.compact}
        onSelect={opts.onSelect}
        onWatch={watchFor(tile)}
        onMenu={opts.menu === false ? undefined : openMenu(tile)}
        onRatio={opts.focused && !opts.compact ? setFocusedRatio : undefined}
      />
    );

  let content: React.ReactNode;
  if (snapshot.ring && alone && !watchActive) {
    content = (
      <CallingView
        roomId={roomId}
        lookup={lookup}
        ring={snapshot.ring}
        compact={compact}
        onRingAgain={() => void session.ringAgain()}
      />
    );
  } else if (tiles.length === 0 || !focused) {
    content = <span className={css.empty}>{t('call.statusConnecting')}</span>;
  } else if (docked) {
    content = (
      <div className={css.dockedRow}>
        {watchActive && (
          <div className={css.dockedWatch}>
            {renderTile({ kind: 'watch', key: WATCH_TILE_KEY }, { compact: true })}
          </div>
        )}
        {shownParticipants(snapshot).map((p) => {
          const tile: ParticipantTile = {
            kind: 'participant',
            key: p.identity,
            participant: p,
            screen: false,
          };
          return p.camera ? (
            <div key={tile.key} className={css.dockedVideo}>
              {renderTile(tile, { compact: true })}
            </div>
          ) : (
            <AvatarBubble key={tile.key} participant={p} lookup={lookup} onMenu={openMenu(tile)} />
          );
        })}
        {people
          .filter((tile) => tile.screen)
          .map((tile) => (
            <div key={tile.key} className={css.dockedVideo}>
              {renderTile(tile, { compact: true })}
            </div>
          ))}
      </div>
    );
  } else if (stageView) {
    const others = tiles.filter((tile) => tile.key !== focused.key && tile.kind !== 'watch');
    const fill = watchFocused && !compact;
    const hasStrip = !compact && others.length > 0;
    const hideMembers = ui.hideMembers;
    const showStrip = hasStrip && !hideMembers;
    const membersLabel = hideMembers ? t('call.showMembers') : t('call.hideMembers');
    content = (
      <>
        <div className={fill ? css.stageMainFill : css.stageMain}>
          <div
            key={focused.key}
            className={
              fill
                ? hasStrip && hideMembers
                  ? css.stageFocusFillToggle
                  : css.stageFocusFill
                : showStrip
                  ? css.stageFocusWithStrip
                  : css.stageFocus
            }
            style={
              focusedRatio ? ({ '--focus-ratio': focusedRatio } as React.CSSProperties) : undefined
            }
          >
            {renderTile(focused, {
              focused: true,
              compact,
              onSelect: compact ? undefined : () => select(focused.key),
              menu: !compact,
            })}
            {hasStrip && (
              <Tooltip content={membersLabel}>
                <button
                  type="button"
                  className={hideMembers ? css.stripToggleCollapsed : css.stripToggle}
                  onClick={() => setUi((prev) => ({ ...prev, hideMembers: !prev.hideMembers }))}
                  aria-expanded={!hideMembers}
                  aria-label={membersLabel}
                >
                  {hideMembers ? (
                    <CaretUpIcon size={16} weight="bold" />
                  ) : (
                    <CaretDownIcon size={16} weight="bold" />
                  )}
                  <UsersThreeIcon size={20} weight="fill" />
                </button>
              </Tooltip>
            )}
          </div>
        </div>
        {showStrip && (
          <div className={css.strip}>
            {others.map((tile) => (
              <div key={tile.key} className={css.stripItem}>
                {renderTile(tile, { compact: true, onSelect: () => select(tile.key) })}
              </div>
            ))}
          </div>
        )}
      </>
    );
  } else {
    content = (
      <div
        className={css.grid}
        style={{
          maxWidth: grid.columns * grid.tileWidth + GRID_GAP * (grid.columns - 1),
        }}
      >
        {gridTiles.map((tile) => (
          <div key={tile.key} className={css.gridItem} style={{ width: grid.tileWidth }}>
            {renderTile(tile, { onSelect: () => select(tile.key) })}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className={compact ? css.stageCompact : css.stage} style={style}>
      <div ref={grid.ref} className={css.area}>
        {content}
      </div>
      {showMini && (
        <WatchSlot
          startedByName={watchStartedBy}
          nameOf={nameOf}
          variant="mini"
          onSelect={focusWatch}
        />
      )}
      {!compact && panel === 'reactions' && (
        <ReactionsPanel session={session} handRaised={!!own?.handRaised} onClose={closePanel} />
      )}
      {!compact && panel === 'soundboard' && soundboardEnabled && (
        <SoundboardPanel session={session} onClose={closePanel} />
      )}
      {userMenu?.screen && (
        <StreamCallMenu
          anchor={userMenu}
          roomId={roomId}
          isSelf={!!userMenu.local}
          onClose={closeUserMenu}
        />
      )}
      {userMenu && !userMenu.screen && (
        <UserCallMenu
          anchor={userMenu}
          roomId={roomId}
          isSelf={userMenu.userId === myId}
          onClose={closeUserMenu}
        />
      )}
    </div>
  );
}

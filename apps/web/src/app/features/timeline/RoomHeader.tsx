import { useState, useEffect, useRef } from 'react';
import type { WizardClient as MatrixClient } from '@wizardchat/core';
import {
  PushPinIcon,
  PhoneIcon,
  UsersIcon,
  ClockCounterClockwiseIcon,
  PuzzlePieceIcon,
  DotsThreeVerticalIcon,
  CalendarDotsIcon,
  EyeIcon,
  EyeSlashIcon,
  GlobeIcon,
  LockSimpleIcon,
  LockSimpleOpenIcon,
} from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { RoomTypeIcon } from '@/app/components/icons/RoomTypeIcon';
import { Avatar } from '@/app/components/Avatar';
import { Tooltip } from '@/app/components/Tooltip';
import {
  membersPanelOpenAtom,
  openRoomChatAtom,
  presenceMapAtom,
  presenceVisibleAtom,
  widgetsPanelOpenAtom,
} from '@/app/store/atoms';
import { mergeHomeAndDmsAtom } from '@/app/store/atoms/settings';
import { useRoomMenu } from '@/app/pages/client/hooks/useRoomMenu';
import { anchorFromElement, useContextMenu } from '@/app/hooks/useContextMenu';
import { useWidgets } from '@/app/hooks/useWidgets';
import { useCanSendState } from '@/app/hooks/useCanSendState';
import { useRoom, useRoomDetails } from '@/app/data';
import { FormattedTopic } from '@/app/features/room/roomsettings/TopicEditor';
import { isDmRoom, isForumRoom, isVoiceRoom } from '@/util/matrix';
import { isModOnly, shortcutKey } from '@/app/features/keyboardShortcuts/keyEvents';
import { PinnedMessagesPopover } from './PinnedMessagesPopover';
import { RoomPanelButtons } from './RoomPanelButtons';
import { JumpToDateDialog } from './JumpToDateDialog';
import { useEscape } from '@/app/hooks/useEscape';
import * as css from './RoomHeader.css';

interface RoomHeaderProps {
  client: MatrixClient;
  roomId: string;
  onJumpToEvent?: (eventId: string) => void;
  onStartCall?: (roomId: string, ring: boolean) => void;
  callActive?: boolean;
  othersInCall?: boolean;
  inCallElsewhere?: boolean;
}

export function RoomHeader({
  client,
  roomId,
  onJumpToEvent,
  onStartCall,
  callActive = false,
  othersInCall = false,
  inCallElsewhere = false,
}: RoomHeaderProps) {
  const { t } = useTranslation();
  const toggleMembersPanel = useSetAtom(membersPanelOpenAtom);
  const membersPanelOpen = useAtomValue(membersPanelOpenAtom);
  const [widgetsPanelOpen, setWidgetsPanelOpen] = useAtom(widgetsPanelOpenAtom);
  const { widgets } = useWidgets(client, roomId);
  const room = useRoom(roomId);
  const [showPinned, setShowPinned] = useState(false);

  useEffect(() => {
    if (!onJumpToEvent) return;
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !isModOnly(e) || e.altKey || e.shiftKey) return;
      if (shortcutKey(e) !== 'p') return;
      e.preventDefault();
      setShowPinned((v) => !v);
      setShowTopic(false);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onJumpToEvent]);
  const [showJumpToDate, setShowJumpToDate] = useState(false);
  const [showTopic, setShowTopic] = useState(false);
  // Calls are available in any joined room (DM or group) that isn't a space.
  const can = useCanSendState(roomId);
  const canJoinCall = can('org.matrix.msc3401.call.member');
  const joined = !!room && !room.isInvite;
  const isVoice = isVoiceRoom(room);
  const isForum = isForumRoom(room);
  const joinsRunningCall = othersInCall || inCallElsewhere;
  const callLive = callActive || joinsRunningCall;
  // Voice rooms are joined from the sidebar
  const showCall = joined && !!onStartCall && !isVoice && (canJoinCall || callActive);
  const callLabel = callActive
    ? t('call.callActive')
    : inCallElsewhere
      ? t('call.joinHere')
      : othersInCall
        ? t('call.joinCall')
        : t('call.startCall');
  const callTooltip =
    inCallElsewhere && !callActive ? (
      <>
        {t('call.inCallElsewhere')}
        <br />
        {callLabel}
      </>
    ) : (
      callLabel
    );
  const hasLeftHeaderActions = showCall || onJumpToEvent !== undefined;

  const pinnedAnchorRef = useRef<HTMLDivElement>(null);

  const topicPanelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showTopic) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        topicPanelRef.current &&
        !topicPanelRef.current.contains(target) &&
        !(target instanceof Element && target.closest('[data-topic-trigger]'))
      ) {
        setShowTopic(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showTopic]);

  useEscape(showTopic, () => setShowTopic(false));

  useEffect(() => {
    setShowTopic(false);
  }, [roomId]);

  const roomName = room?.name ?? roomId;
  const topic = room?.topic?.trim() ?? '';
  const loadedDetails = useRoomDetails(roomId);
  const details = loadedDetails?.id === roomId ? loadedDetails : null;

  const isDm = isDmRoom(room);
  const presenceVisible = useAtomValue(presenceVisibleAtom);
  const presenceMap = useAtomValue(presenceMapAtom);
  const showsPerson = isDm && !room?.hasOwnName;
  const avatarMxc = room?.avatarUrl ?? null;

  const statuses = details
    ? [
        details.isPublic
          ? { Icon: GlobeIcon, label: t('room.access.public') }
          : details.isEncrypted
            ? { Icon: LockSimpleIcon, label: t('room.header.encrypted') }
            : { Icon: LockSimpleOpenIcon, label: t('room.header.notEncrypted') },
        {
          anyone: { Icon: EyeIcon, label: t('room.header.historyAnyone') },
          newMembers: {
            Icon: ClockCounterClockwiseIcon,
            label: t('room.header.historyNewMembers'),
          },
          members: { Icon: EyeSlashIcon, label: t('room.header.historyMembers') },
        }[details.historyReaders],
      ]
    : [];

  const mergeHomeAndDms = useAtomValue(mergeHomeAndDmsAtom);
  const { openContextMenuAt } = useContextMenu();
  const openRoomChat = useSetAtom(openRoomChatAtom);
  const buildMenu = useRoomMenu(roomId, {
    name: roomName,
    isDm,
    organize: !isDm || mergeHomeAndDms,
    onOpenChat: isVoice ? () => openRoomChat(roomId) : undefined,
  });

  return (
    <div className={css.headerWrapper}>
      {/* Main header bar */}
      <div className={css.header}>
        <span className={css.avatar}>
          <Avatar
            name={roomName}
            id={showsPerson ? room?.dmUserId : roomId}
            mxcUrl={avatarMxc}
            client={client}
            size="sm"
            placeholder={showsPerson ? 'logo' : 'initial'}
            presence={
              isDm && presenceVisible && room?.dmUserId ? presenceMap[room.dmUserId] : undefined
            }
          />
          {!isDm && (
            <span className={css.typeBadge}>
              <RoomTypeIcon isVoice={isVoice} isForum={isForum} size={10} />
            </span>
          )}
        </span>

        <div className={css.nameContainer}>
          <div className={css.nameRow}>
            <Tooltip content={roomId}>
              <h1 className={css.roomName}>
                {room?.isEmpty ? (
                  <em>{t('room.emptyWas', { name: roomName })}</em>
                ) : (
                  <bdi>{roomName}</bdi>
                )}
              </h1>
            </Tooltip>
            {statuses.map(({ Icon, label }) => (
              <Tooltip key={label} content={label}>
                <span className={css.status} role="img" aria-label={label}>
                  <Icon size={14} />
                </span>
              </Tooltip>
            ))}
          </div>
          {topic && (
            <button
              type="button"
              className={css.topicTrigger}
              data-topic-trigger="true"
              aria-expanded={showTopic}
              onClick={() => {
                setShowTopic((v) => !v);
                setShowPinned(false);
              }}
            >
              <bdi>{topic}</bdi>
            </button>
          )}
        </div>

        {showCall && (
          <Tooltip content={callTooltip}>
            <button
              type="button"
              className={callLive ? css.headerBtnActive : css.headerBtn}
              aria-label={callLabel}
              onClick={() => onStartCall(roomId, !joinsRunningCall)}
              disabled={callActive}
            >
              <PhoneIcon size={16} weight={callLive ? 'fill' : 'regular'} />
            </button>
          </Tooltip>
        )}

        {/* Pinned button */}
        {onJumpToEvent && (
          <div ref={pinnedAnchorRef} className={css.headerBtnAnchor}>
            <Tooltip content={t('room.header.pinnedMessages')}>
              <button
                type="button"
                className={showPinned ? css.headerBtnActive : css.headerBtn}
                aria-label={t('room.header.pinnedMessages')}
                onClick={() => {
                  setShowPinned((v) => !v);
                  setShowTopic(false);
                }}
              >
                <PushPinIcon size={16} weight={showPinned ? 'fill' : 'regular'} />
              </button>
            </Tooltip>
          </div>
        )}

        {onJumpToEvent && !isForum && (
          <Tooltip content={t('room.header.jumpToDate')}>
            <button
              type="button"
              className={css.headerBtn}
              aria-label={t('room.header.jumpToDate')}
              onClick={() => setShowJumpToDate(true)}
            >
              <CalendarDotsIcon size={16} />
            </button>
          </Tooltip>
        )}

        <div className={css.headerPanelButtons}>
          {hasLeftHeaderActions && <div className={`${css.headerDivider} ${css.hideOnMobile}`} />}

          {/* A voice room has them in its chat panel */}
          {!isVoice && <RoomPanelButtons roomId={roomId} hideThreads={isForum} />}

          {(widgets.length > 0 || widgetsPanelOpen) && (
            <Tooltip content={t('room.widgets.headerTooltip', { count: widgets.length })}>
              <button
                type="button"
                className={widgetsPanelOpen ? css.headerBtnActive : css.headerBtn}
                aria-label={t('room.widgets.headerTooltip', { count: widgets.length })}
                onClick={() => setWidgetsPanelOpen((v) => !v)}
              >
                <PuzzlePieceIcon size={16} weight={widgetsPanelOpen ? 'fill' : 'regular'} />
              </button>
            </Tooltip>
          )}

          {/* Members toggle button */}
          <Tooltip content={t('common.members')}>
            <button
              type="button"
              className={membersPanelOpen ? css.headerBtnActive : css.headerBtn}
              aria-label={t('common.members')}
              onClick={() => toggleMembersPanel((v) => !v)}
            >
              <UsersIcon size={16} weight={membersPanelOpen ? 'fill' : 'regular'} />
            </button>
          </Tooltip>

          {joined && (
            <Tooltip content={t('common.menu')}>
              <button
                type="button"
                className={css.headerBtn}
                aria-label={t('common.menu')}
                aria-haspopup="menu"
                onClick={(e) =>
                  openContextMenuAt(
                    buildMenu(),
                    anchorFromElement(e.currentTarget),
                    e.currentTarget
                  )
                }
              >
                <DotsThreeVerticalIcon size={16} weight="bold" />
              </button>
            </Tooltip>
          )}
        </div>
      </div>

      {/* Pinned messages */}
      {showPinned && onJumpToEvent && (
        <PinnedMessagesPopover
          client={client}
          roomId={roomId}
          open
          onClose={() => setShowPinned(false)}
          anchorRef={pinnedAnchorRef}
          onJumpTo={onJumpToEvent}
        />
      )}

      {onJumpToEvent && (
        <JumpToDateDialog
          client={client}
          roomId={roomId}
          open={showJumpToDate}
          onClose={() => setShowJumpToDate(false)}
          onJump={onJumpToEvent}
        />
      )}

      {showTopic && (
        <div ref={topicPanelRef}>
          <div className={css.topicPanel}>
            <FormattedTopic
              client={client}
              topic={details?.topic ?? topic}
              html={details?.topicHtml}
              className={css.topicPanelText}
            />
          </div>
        </div>
      )}
    </div>
  );
}

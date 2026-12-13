import { useCallback, useEffect, useRef, useState } from 'react';
import {
  SpeakerHighIcon,
  HashStraightIcon,
  BellSlashIcon,
  DotsThreeVerticalIcon,
  PhoneIcon,
} from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { Avatar } from '@/app/components/Avatar';
import type { PresenceState } from '@/app/store/atoms';
import { Tooltip } from '@/app/components/Tooltip';
import { RoomVoiceParticipants } from '@/app/features/voice/VoiceParticipants';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import { isMenuOpenKey, syntheticMouseEvent } from '@/app/hooks/useContextMenu';
import * as css from './ChatListItem.css';
import type { UnreadState } from '@/util/mentions';
import { vars } from '@/theme/vars.css';

interface ChatListItemProps {
  name: string;
  formerName?: boolean;
  roomId: string;
  avatarMxc?: string | null;
  avatarUrl?: string | null;
  avatarPlaceholder?: 'initial' | 'logo';
  avatarId?: string;
  isActive: boolean;
  unread?: UnreadState;
  hasVoiceRoom?: boolean;
  hasActiveCall?: boolean;
  isInCall?: boolean;
  isMuted?: boolean;
  showTypeBadge?: boolean;
  hideAvatar?: boolean;
  voiceMembers?: string[];
  compactVoice?: boolean;
  preview?: string | null;
  presence?: PresenceState;
  onClick: () => void;
  onDoubleClick?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  onMenuClick?: (e: React.MouseEvent) => void;
}

export function ChatListItem({
  name,
  formerName,
  roomId,
  avatarMxc,
  avatarUrl,
  avatarPlaceholder,
  avatarId,
  isActive,
  unread,
  hasVoiceRoom,
  hasActiveCall,
  isInCall,
  isMuted,
  showTypeBadge,
  hideAvatar,
  voiceMembers,
  compactVoice,
  preview,
  presence,
  onClick,
  onDoubleClick,
  onContextMenu,
  onMenuClick,
}: ChatListItemProps) {
  const { t } = useTranslation();
  const label = formerName ? <em>{t('room.emptyWas', { name })}</em> : <bdi>{name}</bdi>;
  const client = getMatrixClientOrNull();
  const itemClass = css.roomItem;
  const prevUnreadRef = useRef<number | undefined>(undefined);
  const [bumping, setBumping] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);

  const mentions = unread?.mentions ?? 0;
  const isUnread = !!unread?.unread;

  const openMenuAt = useCallback(
    (x: number, y: number) => {
      onMenuClick?.(syntheticMouseEvent(x, y, rowRef.current));
    },
    [onMenuClick]
  );

  useEffect(() => {
    if (prevUnreadRef.current !== undefined && mentions > prevUnreadRef.current) {
      setBumping(true);
      const timer = setTimeout(() => setBumping(false), 150);
      prevUnreadRef.current = mentions;
      return () => clearTimeout(timer);
    }
    prevUnreadRef.current = mentions;
  }, [mentions]);

  return (
    <div>
      <div
        ref={rowRef}
        className={itemClass}
        data-active={isActive}
        data-has-notif={isUnread ? 'true' : undefined}
        data-in-call={isInCall ? 'true' : undefined}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        onContextMenu={onContextMenu}
        role="button"
        tabIndex={0}
        aria-current={isActive ? 'page' : undefined}
        onKeyDown={(e) => {
          if (isMenuOpenKey(e)) {
            e.preventDefault();
            openMenuAt(0, 0);
            return;
          }
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick();
          }
        }}
      >
        {/* Avatar with optional type badge */}
        {showTypeBadge && hideAvatar ? (
          <span
            className={hasVoiceRoom && isInCall ? css.roomTypeIconVoice : css.roomTypeIcon}
            style={
              hasVoiceRoom && isInCall
                ? { color: vars.color.success }
                : isActive
                  ? { color: vars.color.textPrimary }
                  : undefined
            }
            title={hasVoiceRoom ? t('room.joinVoice') : undefined}
          >
            {hasVoiceRoom ? (
              <SpeakerHighIcon size={20} weight="fill" />
            ) : (
              <HashStraightIcon size={20} weight="bold" />
            )}
          </span>
        ) : (
          <span className={css.avatarWrap}>
            <span className={avatarUrl ? css.chatAvatar : css.chatAvatarOpen}>
              {avatarUrl ? (
                <img src={avatarUrl} alt={name} className={css.chatAvatarImg} />
              ) : (
                <Avatar
                  name={name}
                  id={avatarId ?? roomId}
                  mxcUrl={avatarMxc ?? null}
                  client={client ?? undefined}
                  size="sm"
                  placeholder={avatarPlaceholder}
                  presence={presence}
                />
              )}
            </span>
            {showTypeBadge && (
              <span
                className={hasVoiceRoom && isInCall ? css.roomTypeBadgeVoice : css.roomTypeBadge}
                style={
                  hasVoiceRoom && isInCall
                    ? { color: vars.color.success }
                    : isActive
                      ? { color: vars.color.textPrimary }
                      : undefined
                }
                title={hasVoiceRoom ? t('room.joinVoice') : undefined}
              >
                {hasVoiceRoom ? (
                  <SpeakerHighIcon size={12} weight="fill" />
                ) : (
                  <HashStraightIcon size={12} weight="bold" />
                )}
              </span>
            )}
          </span>
        )}

        {preview ? (
          <span className={css.chatTextStack}>
            <span className={css.chatTextContent}>{label}</span>
            <span className={css.chatPreview}>
              <bdi>{preview}</bdi>
            </span>
          </span>
        ) : (
          <span className={css.chatTextContent}>{label}</span>
        )}

        <span className={css.itemBadges}>
          {hasActiveCall && (
            <span className={css.callBadge} title={t('call.joinCall')}>
              <PhoneIcon size={16} weight="fill" />
            </span>
          )}

          {isMuted && (
            <span className={css.mutedBadge} title={t('room.notifications.mute')}>
              <BellSlashIcon size={12} />
            </span>
          )}

          {mentions > 0 ? (
            <span
              className={[css.mentionBadge, bumping && css.badgeBump].filter(Boolean).join(' ')}
            >
              {mentions > 99 ? '99+' : mentions}
            </span>
          ) : isUnread ? (
            <span className={css.unreadDot} />
          ) : null}
        </span>

        {onMenuClick && (
          <Tooltip content={t('common.menu')}>
            <button
              type="button"
              className={css.itemMenuButton}
              aria-label={t('common.menu')}
              onClick={onMenuClick}
            >
              <DotsThreeVerticalIcon size={16} weight="bold" />
            </button>
          </Tooltip>
        )}
      </div>
      {/* Voice participants list: only mounted for rooms that actually have a voice room */}
      {hasVoiceRoom && !!voiceMembers && voiceMembers.length > 0 && (
        <RoomVoiceParticipants userIds={voiceMembers} roomId={roomId} compact={compactVoice} />
      )}
    </div>
  );
}

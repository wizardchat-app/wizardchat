import { memo, useMemo, useRef, useCallback, useEffect } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useUiDensitySizes } from '@/app/hooks/useUiDensitySync';
import { useTranslation } from 'react-i18next';
import { useAtomValue, useSetAtom } from 'jotai';
import { Tooltip } from '@/app/components/Tooltip';
import {
  currentRoomIdAtom,
  userProfileAtom,
  presenceVisibleAtom,
  ownPresenceAtom,
  userIdAtom,
} from '@/app/store/atoms';
import type { PresenceState } from '@/app/store/atoms';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import { Avatar } from '@/app/components/Avatar';
import { EmptyState } from '@/app/components/EmptyState';
import { useSyncReady } from '@/app/hooks/useSync';
import { useRoom, useRoomSettings } from '@/app/data';
import { useMembers } from './useMembers';
import type { MemberEntry } from './useMembers';
import {
  buildRoleSections,
  getRoleKey,
  getRoleRank,
  getRoomCreators,
  isRoleHeader,
} from './memberRoles';
import type { RoleSectionItem } from './memberRoles';
import { useUserStatusText } from '@/app/features/status/customStatus';
import { useRoleColors } from '@/app/hooks/useUsernameColor';
import { RoleDot, RoleIcon } from './RoleBits';
import * as css from './MembersList.css';

const MemberRow = memo(function MemberRow({
  member,
  client,
  roomId,
  showPresence,
  ownPresence,
  nameColor,
  dotColor,
}: {
  member: MemberEntry;
  client: ReturnType<typeof getMatrixClientOrNull>;
  roomId: string | null;
  showPresence: boolean;
  ownPresence: PresenceState | undefined;
  nameColor?: string;
  dotColor?: string;
}) {
  const setProfile = useSetAtom(userProfileAtom);
  const localUserId = useAtomValue(userIdAtom);

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      if (!roomId) return;
      const rect = e.currentTarget.getBoundingClientRect();
      setProfile({
        userId: member.userId,
        roomId,
        anchorRect: { top: rect.top, left: rect.left, width: rect.width, height: rect.height },
      });
    },
    [member.userId, roomId, setProfile]
  );

  const statusText = useUserStatusText(client, member.userId, true);
  const presence = showPresence
    ? member.userId === localUserId
      ? ownPresence
      : member.presence
    : undefined;

  return (
    <Tooltip content={member.userId}>
      <div
        className={css.memberRow}
        onClick={handleClick}
        role="button"
        tabIndex={0}
        style={{ cursor: 'pointer' }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleClick(e as unknown as React.MouseEvent);
          }
        }}
      >
        <Avatar
          name={member.displayName}
          id={member.userId}
          mxcUrl={member.avatarMxc}
          client={client ?? undefined}
          size="sm"
          placeholder="logo"
          presence={presence}
        />
        {statusText ? (
          <span className={css.memberText}>
            <span className={css.memberNameStacked} style={{ color: nameColor }}>
              <RoleDot color={dotColor} />
              <bdi>{member.displayName}</bdi>
            </span>
            <span className={css.memberStatus}>{statusText}</span>
          </span>
        ) : (
          <span className={css.memberName} style={{ color: nameColor }}>
            <RoleDot color={dotColor} />
            <bdi>{member.displayName}</bdi>
          </span>
        )}
      </div>
    </Tooltip>
  );
});

interface MembersListProps {
  roomId?: string | null;
}

export function MembersList({ roomId: propRoomId }: MembersListProps = {}) {
  const { t } = useTranslation();
  const client = getMatrixClientOrNull();
  const atomRoomId = useAtomValue(currentRoomIdAtom);
  const roomId = propRoomId ?? atomRoomId;
  const showPresence = useAtomValue(presenceVisibleAtom);
  const ownPresence = useAtomValue(ownPresenceAtom);
  const syncReady = useSyncReady();
  const ownPresenceGated: PresenceState | undefined =
    showPresence && syncReady ? ownPresence : undefined;
  const { members, invited, loading, partial } = useMembers(client, roomId);
  const memberCount = useRoom(roomId)?.memberCount ?? 0;
  const countsKnown = !partial || members.length >= memberCount;

  const { data: settings } = useRoomSettings(roomId);
  const creators = useMemo(() => getRoomCreators(settings), [settings]);
  const roleColors = useRoleColors(roomId);
  const roles = roleColors.roles;

  const sortedMembers = useMemo(() => {
    return [...members]
      .sort((a, b) => a.displayName.localeCompare(b.displayName))
      .sort((a, b) => getRoleRank(getRoleKey(b, creators)) - getRoleRank(getRoleKey(a, creators)));
  }, [members, creators]);

  const roleSections = useMemo(() => {
    const sections = buildRoleSections(sortedMembers, creators, t, roles);
    if (invited.length === 0) return sections;
    return [
      ...sections,
      {
        kind: 'role' as const,
        roleKey: 'invited',
        label: t('room.members.invited'),
        count: invited.length,
      },
      ...invited.map((member) => ({ kind: 'member' as const, member })),
    ];
  }, [sortedMembers, invited, creators, t, roles]);

  const scrollRef = useRef<HTMLDivElement>(null);

  const { roleHeader: roleHeaderSize, memberRow: memberRowSize } = useUiDensitySizes();

  // A new getItemKey makes the virtualizer recompute row offsets when sections change at the same count
  const getItemKey = useCallback(
    (index: number) => {
      const item = roleSections[index];
      return isRoleHeader(item) ? `role-${item.roleKey}` : item.member.userId;
    },
    [roleSections]
  );

  const virtualizer = useVirtualizer({
    count: roleSections.length,
    getScrollElement: () => scrollRef.current,
    getItemKey,
    estimateSize: (index) => (isRoleHeader(roleSections[index]) ? roleHeaderSize : memberRowSize),
    overscan: 5,
  });

  useEffect(() => {
    virtualizer.measure();
  }, [roleHeaderSize, memberRowSize, virtualizer]);

  // Reset scroll position when switching rooms
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [roomId]);

  if (!roomId) return null;

  return (
    <div className={css.membersListContainer}>
      {loading && sortedMembers.length === 0 ? (
        <div className={css.skeletonList}>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className={css.skeletonRow}>
              <div className={css.skeletonAvatar} />
              <div className={css.skeletonLine} />
            </div>
          ))}
        </div>
      ) : roleSections.length === 0 ? (
        <EmptyState>{t('room.noMembers')}</EmptyState>
      ) : (
        <div ref={scrollRef} className={css.membersScrollArea}>
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const item: RoleSectionItem = roleSections[virtualRow.index];
              const rowStyle = {
                position: 'absolute' as const,
                top: 0,
                left: 0,
                width: '100%',
                height: `${virtualRow.size}px`,
                transform: `translateY(${virtualRow.start}px)`,
              };

              if (isRoleHeader(item)) {
                return (
                  <div key={`role-${item.roleKey}`} className={css.roleHeader} style={rowStyle}>
                    {item.role && <RoleIcon icon={item.role.icon} label={item.label} />}
                    <span className={css.roleHeaderLabel}>{item.label}</span>
                    {countsKnown && <span className={css.roleHeaderCount}>{item.count}</span>}
                  </div>
                );
              }

              return (
                <div key={item.member.userId} style={rowStyle}>
                  <MemberRow
                    member={item.member}
                    client={client}
                    roomId={roomId}
                    showPresence={showPresence}
                    ownPresence={ownPresenceGated}
                    nameColor={
                      item.member.isPending ? undefined : roleColors.nameColor(item.member.userId)
                    }
                    dotColor={
                      item.member.isPending ? undefined : roleColors.dotColor(item.member.userId)
                    }
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

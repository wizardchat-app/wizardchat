import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { RoomSummary } from '@wizardchat/core';
import { getMatrixClient, getMatrixClientOrNull } from '@/client/initMatrix';
import { useAllRooms } from '@/app/data';
import { USER_ID_PATTERN } from '@/app/features/room/UserPickerInput';
import { formatUserId } from '@/util/matrix';
import { roomUnreadState, type UnreadState } from '@/util/mentions';

export interface DmEntry {
  room: RoomSummary;
  roomId: string;
  name: string;
  partnerId: string;
  partnerName: string;
  partnerAvatarMxc: string | null;
  avatarMxc: string | null;
  unread: UnreadState;
}

/** A DM's own name if it has one, else the other person's */
export function dmName(room: RoomSummary): string {
  return room.name || room.dmUserName || formatUserId(room.dmUserId ?? room.id);
}

const entryCache = new WeakMap<RoomSummary, DmEntry>();

function dmEntry(room: RoomSummary): DmEntry {
  let entry = entryCache.get(room);
  if (!entry) {
    entry = {
      room,
      roomId: room.id,
      name: dmName(room),
      partnerId: room.dmUserId ?? '',
      partnerName: room.dmUserName ?? formatUserId(room.dmUserId ?? room.id),
      partnerAvatarMxc: room.dmUserAvatar,
      avatarMxc: room.avatarUrl,
      unread: roomUnreadState(room),
    };
    entryCache.set(room, entry);
  }
  return entry;
}

/** Joined direct chats, most recently active first */
export function useDms(): DmEntry[] {
  const rooms = useAllRooms();
  return useMemo(
    () =>
      rooms
        .filter((r) => r.isDirect && !r.isInvite && !r.isSpace && !r.isTombstoned)
        .map(dmEntry)
        .sort((a, b) => {
          const at = a.room.lastActivity ?? 0;
          const bt = b.room.lastActivity ?? 0;
          if (at !== bt) return bt - at;
          return a.name.localeCompare(b.name);
        }),
    [rooms]
  );
}

/** The chat {@link startDm} opens with this user instead of starting a new one */
export function useExistingDm(userId: string | undefined): string | null {
  const client = getMatrixClientOrNull();
  const { data } = useQuery({
    queryKey: ['existingDm', client?.userId(), userId],
    queryFn: () => getMatrixClient().existingDm(userId!),
    enabled: !!client && !!userId && USER_ID_PATTERN.test(userId),
    staleTime: 0,
  });
  return data ?? null;
}

/** Opens the existing direct chat with a user, or starts one; resolves to its room id */
export function startDm(userId: string): Promise<string> {
  return getMatrixClient().startDm(userId);
}

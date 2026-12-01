import { useEffect, useMemo } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ThreadInfo, ThreadUnread } from '@wizardchat/core';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import { useRoom } from '@/app/data';
import { sumUnread, type UnreadState } from '@/util/mentions';

export function isThreadInfoUnread(
  info: Pick<ThreadInfo, 'rootEventId' | 'latestSender' | 'latestTimestamp'> & {
    latestEventId?: string | null;
  },
  myUserId: string | null | undefined,
  lastSeen: Record<string, string>
): boolean {
  if (!info.latestSender || info.latestSender === myUserId) return false;
  const seenValue = lastSeen[info.rootEventId];
  if (info.latestEventId && seenValue === info.latestEventId) return false;
  const latest = info.latestTimestamp ?? 0;
  const seen = Number(seenValue ?? 0);
  return Number.isFinite(seen) ? latest > seen : false;
}

export function useRoomThreads(roomId: string | null | undefined): ThreadInfo[] {
  const client = getMatrixClientOrNull();
  const activity = useRoom(roomId)?.lastActivity ?? null;
  const { data } = useQuery<ThreadInfo[]>({
    queryKey: ['roomThreads', roomId ?? '', activity],
    queryFn: async () => (await client!.threads(roomId!, false)).threads,
    enabled: !!client && !!roomId,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    retry: false,
  });
  return data ?? [];
}

const NO_THREAD_UNREADS = new Map<string, ThreadUnread>();

function threadUnreadsQuery(roomId: string | null | undefined) {
  const client = getMatrixClientOrNull();
  return {
    queryKey: ['threadUnreads', roomId ?? ''],
    queryFn: async () =>
      new Map((await client!.threadUnreads(roomId!)).map((t) => [t.rootEventId, t])),
    enabled: !!client && !!roomId,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
    retry: false,
  };
}

export function useThreadUnreads(roomId: string | null | undefined): Map<string, ThreadUnread> {
  return useQuery(threadUnreadsQuery(roomId)).data ?? NO_THREAD_UNREADS;
}

export function useRoomThreadsUnread(roomId: string | null | undefined): UnreadState {
  const unreads = useThreadUnreads(roomId);
  const room = useRoom(roomId);
  const queryClient = useQueryClient();
  const signature = room
    ? `${room.lastActivity}|${room.unreadMessages}|${room.unreadMentions}|${room.unreadThreads}`
    : '';
  useEffect(() => {
    if (roomId) void queryClient.invalidateQueries({ queryKey: ['threadUnreads', roomId] });
  }, [queryClient, roomId, signature]);
  return useMemo(
    () =>
      sumUnread(
        [...unreads.values()].map((t) => ({ mentions: Number(t.mentions), unread: t.unread > 0 }))
      ),
    [unreads]
  );
}

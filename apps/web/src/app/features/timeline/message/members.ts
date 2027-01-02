import { useMemo } from 'react';
import { skipToken, useQuery } from '@tanstack/react-query';
import type { Member } from '@wizardchat/core';
import { queryKeys } from '@/app/data';

const byIdCache = new WeakMap<Member[], Map<string, Member>>();
const EMPTY = new Map<string, Member>();
const NONE: Member[] = [];

const useCached = (queryKey: readonly unknown[]) =>
  useQuery<Member[]>({ queryKey, queryFn: skipToken }).data;

function indexed(members: Member[]): Map<string, Member> {
  let byId = byIdCache.get(members);
  if (!byId) {
    byId = new Map(members.map((m) => [m.userId, m]));
    byIdCache.set(members, byId);
  }
  return byId;
}

export function useLoadedMembers(roomId: string | null | undefined): ReadonlyMap<string, Member> {
  const full = useCached(queryKeys.members(roomId ?? ''));
  const local = useCached(queryKeys.localMembers(roomId ?? '')) ?? NONE;
  const chat = useCached(queryKeys.chatMembers(roomId ?? '')) ?? NONE;
  return useMemo(() => {
    if (full) return indexed(full);
    if (!chat.length) return local.length ? indexed(local) : EMPTY;
    return new Map([...indexed(local), ...indexed(chat)]);
  }, [full, local, chat]);
}

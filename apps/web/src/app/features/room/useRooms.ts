import { useMemo } from 'react';
import { useAtomValue } from 'jotai';
import type { InviteInfo, RoomSummary, SpaceNode } from '@wizardchat/core';
import { useHomeOrder, sortByHomeOrder, sortByActivity } from './roomOrder';
import { pinnedSubSpacesAtom } from '@/app/store/atoms/rooms';
import { mergeHomeAndDmsAtom, sortRoomsByActivityAtom } from '@/app/store/atoms/settings';
import { callRoomIdAtom } from '@/app/store/atoms/call';
import {
  childrenOf,
  isInAnySpace,
  useAllRooms,
  useJoinedSpaces,
  useSpaceGraph,
  useSyncReady,
} from '@/app/data';
import { formatUserId, isDmRoom, isVoiceRoom } from '@/util/matrix';
import { NO_UNREAD, roomUnreadState, sumUnread, type UnreadState } from '@/util/mentions';
import { useJoinedSpaceInfo } from '@/app/features/space/spaceHierarchy';

export interface RoomEntry {
  room: RoomSummary;
  roomId: string;
  name: string;
  avatarMxc: string | null;
  unread: UnreadState;
  inviterUserId: string | null;
  inviterDisplayName: string | null;
  hasVoiceRoom: boolean;
}

const entryCache = new WeakMap<RoomSummary, RoomEntry>();

// Reused for an unchanged room, so its memoized row doesn't render again
export function roomEntry(room: RoomSummary): RoomEntry {
  let entry = entryCache.get(room);
  if (!entry) entryCache.set(room, (entry = buildRoomEntry(room)));
  return entry;
}

function buildRoomEntry(room: RoomSummary, invite?: InviteInfo | null): RoomEntry {
  const hasVoiceRoom = isVoiceRoom(room);

  let inviterUserId: string | null = null;
  let inviterDisplayName: string | null = null;
  if (room.isInvite && invite) {
    inviterUserId = invite.inviterId;
    inviterDisplayName = invite.inviterName ?? formatUserId(invite.inviterId) ?? null;
  }

  return {
    room,
    roomId: room.id,
    name: room.name ?? room.id,
    avatarMxc: room.avatarUrl ?? null,
    unread: roomUnreadState(room),
    inviterUserId,
    inviterDisplayName,
    hasVoiceRoom,
  };
}

export function useRooms() {
  const allRooms = useAllRooms();
  const graph = useSpaceGraph();
  const homeOrder = useHomeOrder();
  const byActivity = useAtomValue(sortRoomsByActivityAtom);
  const loading = !useSyncReady();

  const rooms = useMemo((): RoomEntry[] => {
    const entries = allRooms
      .filter((room) => {
        if (room.isInvite) return false;
        if (room.isTombstoned) return false;
        if (isDmRoom(room)) return false;

        // Home: rooms not in any space.
        return !isInAnySpace(graph, room.id);
      })
      .map(roomEntry);
    if (byActivity) {
      return sortByActivity(
        entries,
        (e) => e.room.lastActivity,
        (e) => e.name
      );
    }
    return sortByHomeOrder(
      entries,
      homeOrder,
      (e) => e.roomId,
      (e) => e.name
    );
  }, [allRooms, graph, homeOrder, byActivity]);

  return { rooms, loading };
}

export interface SpaceEntry {
  roomId: string;
  name: string;
  avatarMxc: string | null;
  unread: UnreadState;
  hasCall: boolean;
}

export interface SpacesData {
  spaces: SpaceEntry[];
  homeUnread: UnreadState;
  dmsUnread: UnreadState;
  homeHasCall: boolean;
  dmsHasCall: boolean;
}

function isJoinedSpace(graph: SpaceNode[], id: string): boolean {
  return graph.some((s) => s.spaceId === id);
}

export function useSpaces() {
  const allRooms = useAllRooms();
  const graph = useSpaceGraph();
  const topLevel = useJoinedSpaces();
  const pinnedSubSpacesArr = useAtomValue(pinnedSubSpacesAtom);
  const mergeHomeAndDms = useAtomValue(mergeHomeAndDmsAtom);
  const callRoomId = useAtomValue(callRoomIdAtom);

  const pinnedJoined = useMemo(() => {
    const top = new Set(topLevel.map((s) => s.id));
    return pinnedSubSpacesArr.filter((id) => !top.has(id) && isJoinedSpace(graph, id));
  }, [pinnedSubSpacesArr, topLevel, graph]);
  const spaceInfo = useJoinedSpaceInfo(pinnedJoined);

  return useMemo((): SpacesData => {
    const roomsById = new Map(allRooms.map((r) => [r.id, r]));

    const aggregateUnread = (
      spaceId: string,
      visited = new Set<string>()
    ): { unread: UnreadState; hasCall: boolean } => {
      if (visited.has(spaceId) || !isJoinedSpace(graph, spaceId))
        return { unread: NO_UNREAD, hasCall: false };
      visited.add(spaceId);
      const states: UnreadState[] = [];
      let hasCall = false;
      for (const { roomId: childId } of childrenOf(graph, spaceId)) {
        if (isJoinedSpace(graph, childId)) {
          const sub = aggregateUnread(childId, visited);
          states.push(sub.unread);
          if (sub.hasCall) hasCall = true;
          continue;
        }
        const child = roomsById.get(childId);
        if (!child || child.isInvite) continue;
        if (isDmRoom(child)) continue;
        if (child.isTombstoned) continue;
        if (childId === callRoomId) hasCall = true;
        states.push(roomUnreadState(child));
      }
      return { unread: sumUnread(states), hasCall };
    };

    const toEntry = (id: string, name: string | null, avatarMxc: string | null): SpaceEntry => ({
      roomId: id,
      name: name || id,
      avatarMxc,
      ...aggregateUnread(id),
    });

    const spaces: SpaceEntry[] = [
      ...topLevel.map((space) => toEntry(space.id, space.name, space.avatarUrl ?? null)),
      ...pinnedJoined.map((id) => {
        const info = spaceInfo.get(id);
        return toEntry(id, info?.name ?? null, info?.avatarUrl ?? null);
      }),
    ];

    const joinedRooms = allRooms.filter((room) => !room.isInvite && !room.isTombstoned);

    // Home: rooms not in any space, not DMs
    const homeRooms = joinedRooms.filter(
      (room) => !isDmRoom(room) && !isInAnySpace(graph, room.id)
    );
    const homeUnread = sumUnread(homeRooms.map(roomUnreadState));
    const homeHasCall = homeRooms.some((r) => r.id === callRoomId);

    // DMs
    const dmRooms = joinedRooms.filter((room) => isDmRoom(room));
    const dmsUnread = sumUnread(dmRooms.map(roomUnreadState));
    const dmsHasCall = dmRooms.some((r) => r.id === callRoomId);

    return {
      spaces,
      homeUnread: mergeHomeAndDms ? sumUnread([homeUnread, dmsUnread]) : homeUnread,
      dmsUnread,
      homeHasCall: homeHasCall || (mergeHomeAndDms && dmsHasCall),
      dmsHasCall,
    };
  }, [allRooms, graph, topLevel, pinnedJoined, spaceInfo, callRoomId, mergeHomeAndDms]);
}

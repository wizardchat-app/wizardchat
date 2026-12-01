import { useMemo } from 'react';
import type { RoomSummary, SpaceNode } from '@wizardchat/core';
import { childrenOf, useAllRooms, useSpaceGraph } from '@/app/data';
import { isDmRoom } from '@/util/matrix';
import { NO_UNREAD, roomUnreadState, sumUnread, type UnreadState } from '@/util/mentions';
import { buildRoomEntry, type RoomEntry } from './useRooms';
import {
  resolveSpaceChildren,
  useJoinedSpaceInfo,
  useSpaceHierarchyMap,
} from '@/app/features/space/spaceHierarchy';

export interface HierarchySpaceItem {
  kind: 'space';
  roomId: string;
  categoryKey: string;
  name: string;
  avatarMxc: string | null;
  unread: UnreadState;
  isRoot: boolean;
  depth: number;
}

export interface HierarchyRoomItem {
  kind: 'room';
  roomId: string;
  parentSpaceId: string;
  categoryKey: string;
  entry: RoomEntry;
  depth: number;
}

export type HierarchyItem = HierarchySpaceItem | HierarchyRoomItem;

const EMPTY_FAVOURITES: ReadonlySet<string> = new Set<string>();

function spaceUnreadState(
  spaceId: string,
  graph: SpaceNode[],
  roomsById: Map<string, RoomSummary>,
  exclude: ReadonlySet<string>,
  visited = new Set<string>()
): UnreadState {
  if (visited.has(spaceId)) return NO_UNREAD;
  visited.add(spaceId);
  if (!graph.some((s) => s.spaceId === spaceId)) return NO_UNREAD;

  const states: UnreadState[] = [];
  for (const { roomId: childId } of childrenOf(graph, spaceId)) {
    if (graph.some((s) => s.spaceId === childId)) {
      states.push(spaceUnreadState(childId, graph, roomsById, exclude, visited));
      continue;
    }
    const child = roomsById.get(childId);
    if (!child || child.isInvite) continue;
    // Favourited rooms are rendered in their own section, so their unread
    // must not also light up the ancestor space header.
    if (exclude.has(childId)) continue;
    if (isDmRoom(child)) continue;
    if (child.isTombstoned) continue;
    states.push(roomUnreadState(child));
  }
  return sumUnread(states);
}

interface SubspaceNode {
  header: HierarchySpaceItem;
  rooms: HierarchyRoomItem[];
  spaces: SubspaceNode[];
}

interface BuiltSubtree {
  rooms: HierarchyRoomItem[];
  spaces: SubspaceNode[];
  claimed: Set<string>;
  activeChain: boolean;
}

export function useSpaceHierarchy(
  spaceId: string | null,
  exclude: ReadonlySet<string> = EMPTY_FAVOURITES
): HierarchyItem[] {
  const allRooms = useAllRooms();
  const graph = useSpaceGraph();
  const { map: serverMap } = useSpaceHierarchyMap(spaceId);

  const joinedSpaceIds = useMemo(() => graph.map((s) => s.spaceId), [graph]);
  const spaceInfo = useJoinedSpaceInfo(joinedSpaceIds);

  return useMemo((): HierarchyItem[] => {
    if (!spaceId) return [];
    const roomsById = new Map(allRooms.map((r) => [r.id, r]));
    const joinedSpaces = new Set(joinedSpaceIds);

    const isSpace = (id: string): boolean => {
      const summ = serverMap.get(id);
      if (summ?.room_type === 'm.space') return true;
      return joinedSpaces.has(id) || roomsById.get(id)?.isSpace === true;
    };

    const childIds = (nodeId: string): string[] =>
      resolveSpaceChildren(nodeId, graph, nodeId === spaceId ? serverMap : undefined).map(
        (c) => c.roomId
      );

    const makeRoom = (
      room: RoomSummary,
      parentSpaceId: string,
      catKey: string,
      depth: number
    ): HierarchyRoomItem => ({
      kind: 'room',
      roomId: room.id,
      parentSpaceId,
      categoryKey: catKey,
      entry: buildRoomEntry(room),
      depth,
    });

    const buildTree = (
      nodeId: string,
      depth: number,
      catPrefix: string,
      ancestorsJoined: boolean
    ): BuiltSubtree => {
      const children = childIds(nodeId);
      const activeChain = ancestorsJoined && joinedSpaces.has(nodeId);

      const childSubtrees: Array<{ id: string; catKey: string; sub: BuiltSubtree }> = [];
      const claimed = new Set<string>();
      for (const childId of children) {
        if (!isSpace(childId)) continue;
        const sub = buildTree(childId, depth + 1, `${catPrefix}::${childId}`, activeChain);
        for (const id of sub.claimed) claimed.add(id);
        childSubtrees.push({ id: childId, catKey: `${catPrefix}::${childId}`, sub });
      }

      const spaces: SubspaceNode[] = [];
      for (const { id, catKey, sub } of childSubtrees) {
        const local = spaceInfo.get(id);
        const hasContent = sub.rooms.length > 0 || sub.spaces.length > 0;
        if (!(sub.activeChain && hasContent)) continue;
        const summ = serverMap.get(id);
        const unread = spaceUnreadState(id, graph, roomsById, exclude);
        spaces.push({
          header: {
            kind: 'space',
            roomId: id,
            categoryKey: catKey,
            name: local?.name ?? summ?.name ?? id,
            avatarMxc: local?.avatarUrl ?? summ?.avatar_url ?? null,
            unread,
            isRoot: false,
            depth: depth + 1,
          },
          rooms: sub.activeChain ? sub.rooms : [],
          spaces: sub.spaces,
        });
      }

      const rooms: HierarchyRoomItem[] = [];
      for (const childId of children) {
        if (isSpace(childId)) continue;
        if (claimed.has(childId)) continue;
        const local = roomsById.get(childId);
        if (!local) continue;
        if (local.isInvite) continue;
        if (local.isTombstoned) continue;
        if (isDmRoom(local)) continue;
        if (!activeChain) continue;
        claimed.add(childId);
        rooms.push(makeRoom(local, nodeId, catPrefix, depth + 1));
      }

      return { rooms, spaces, claimed, activeChain };
    };

    const rootCategoryKey = `${spaceId}::${spaceId}`;
    const tree = buildTree(spaceId, 0, rootCategoryKey, true);

    const result: HierarchyItem[] = [];

    const emitSpaces = (sections: SubspaceNode[]) => {
      for (const section of sections) {
        result.push(section.header);
        for (const room of section.rooms) result.push(room);
        emitSpaces(section.spaces);
      }
    };

    if (tree.rooms.length > 0) {
      const rootUnread = spaceUnreadState(spaceId, graph, roomsById, exclude);
      const root = spaceInfo.get(spaceId);
      result.push({
        kind: 'space',
        roomId: spaceId,
        categoryKey: rootCategoryKey,
        name: root?.name ?? spaceId,
        avatarMxc: root?.avatarUrl ?? null,
        unread: rootUnread,
        isRoot: true,
        depth: 0,
      });
      for (const room of tree.rooms) result.push(room);
    }

    emitSpaces(tree.spaces);

    return result;
  }, [allRooms, graph, joinedSpaceIds, spaceInfo, spaceId, exclude, serverMap]);
}

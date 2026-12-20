import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { SpaceSection } from '@wizardchat/core';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import { useAllRooms, useSpaceGraph } from '@/app/data';
import { roomUnreadState, sumUnread, type UnreadState } from '@/util/mentions';
import { buildRoomEntry, type RoomEntry } from './useRooms';
import { useJoinedSpaceInfo } from '@/app/features/space/spaceHierarchy';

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
const EMPTY_SECTIONS: SpaceSection[] = [];

function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function useSpaceHierarchy(
  spaceId: string | null,
  exclude: ReadonlySet<string> = EMPTY_FAVOURITES
): HierarchyItem[] {
  const client = getMatrixClientOrNull();
  const allRooms = useAllRooms();
  const graph = useSpaceGraph();

  const joinedSpaceIds = useMemo(() => graph.map((s) => s.spaceId), [graph]);
  const spaceInfo = useJoinedSpaceInfo(joinedSpaceIds);

  const graphKey = useMemo(
    () =>
      hash(
        graph
          .map(
            (s) =>
              `${s.spaceId}>${s.children.map((c) => `${c.roomId}:${c.order ?? ''}:${c.timestamp}`).join(',')}`
          )
          .join('|')
      ),
    [graph]
  );
  const roomsKey = useMemo(
    () =>
      hash(
        allRooms
          .map(
            (r) =>
              `${r.id}:${+r.isDirect}${+r.isTombstoned}${+r.isInvite}${+r.isKnocked}${+r.isSpace}`
          )
          .join('|')
      ),
    [allRooms]
  );

  const { data } = useQuery({
    queryKey: ['spaceSections', spaceId, graphKey, roomsKey],
    queryFn: async () => (await client!.spaceSections([spaceId!]))[0]?.sections ?? EMPTY_SECTIONS,
    enabled: !!client && !!spaceId,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    gcTime: 60_000,
  });
  const sections = data && data[0]?.spaceId === spaceId ? data : EMPTY_SECTIONS;

  return useMemo((): HierarchyItem[] => {
    if (!spaceId) return [];
    const roomsById = new Map(allRooms.map((r) => [r.id, r]));
    const keys = new Map<string, string>();
    const result: HierarchyItem[] = [];

    for (const section of sections) {
      const isRoot = section.parentId == null;
      const categoryKey = isRoot
        ? `${spaceId}::${spaceId}`
        : `${keys.get(section.parentId!) ?? `${spaceId}::${spaceId}`}::${section.spaceId}`;
      keys.set(section.spaceId, categoryKey);

      const rooms = section.roomIds.flatMap((id) => {
        const room = roomsById.get(id);
        return room ? [room] : [];
      });
      if (isRoot && rooms.length === 0) continue;

      const info = spaceInfo.get(section.spaceId);
      result.push({
        kind: 'space',
        roomId: section.spaceId,
        categoryKey,
        name: info?.name ?? section.name,
        avatarMxc: info?.avatarUrl ?? section.avatarUrl,
        unread: sumUnread(rooms.filter((r) => !exclude.has(r.id)).map(roomUnreadState)),
        isRoot,
        depth: section.depth,
      });
      for (const room of rooms) {
        result.push({
          kind: 'room',
          roomId: room.id,
          parentSpaceId: section.spaceId,
          categoryKey,
          entry: buildRoomEntry(room),
          depth: section.depth + 1,
        });
      }
    }
    return result;
  }, [allRooms, spaceInfo, spaceId, exclude, sections]);
}

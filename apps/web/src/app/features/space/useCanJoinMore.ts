import { useMemo } from 'react';
import { useAllRooms, useKnockedRoomIds, useSpaceGraph } from '@/app/data';
import { useKnownSpaceLevel, useSpaceLevels } from './spaceHierarchy';
import { spaceLevel } from './spaceLevel';

/** Also true until the space's rooms are loaded */
export function useCanJoinMore(spaceId: string): boolean {
  const rooms = useAllRooms();
  const knocked = useKnockedRoomIds();
  const graph = useSpaceGraph();
  useSpaceLevels([spaceId]);
  const level = useKnownSpaceLevel()(spaceId);

  return useMemo(() => {
    if (!level) return true;
    const local = { roomsById: new Map(rooms.map((r) => [r.id, r])), knocked, graph };
    return spaceLevel(spaceId, level, local, '').some((item) =>
      item.kind === 'room'
        ? !item.entry.isJoined && !item.entry.isKnocking
        : !item.section.isJoined && level.get(item.section.spaceId)?.join_rule !== 'invite'
    );
  }, [spaceId, level, rooms, knocked, graph]);
}

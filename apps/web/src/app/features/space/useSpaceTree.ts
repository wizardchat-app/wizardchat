import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useAtom } from 'jotai';
import { useQueryClient } from '@tanstack/react-query';
import { childrenOf, useAllRooms, useKnockedRoomIds, useSpaceGraph } from '@/app/data';
import { useThrottle } from '@/app/hooks/useThrottle';
import { spaceTreeOpenAtom, type SpaceOverviewView } from '@/app/store/atoms';
import {
  resolveSpaceChildren,
  spaceHierarchyQueryKey,
  summaryIsSpace,
  useJoinedSpaceInfo,
  useKnownSpaceLevel,
  useSpaceLevels,
} from './spaceHierarchy';
import {
  isJoinedSpace,
  spaceLevel,
  type LocalState,
  type SpaceLevelItem,
  type SpaceRoomEntry,
  type SpaceSection,
} from './spaceLevel';

interface TreeRowBase {
  /** Ids from the root down to this row: a room can be in several places, so its id isn't unique */
  path: string;
  depth: number;
  parentId: string;
  parentPath: string;
}

interface TreeItemBase extends TreeRowBase {
  position: number;
  siblings: number;
}

export type SpaceTreeRow =
  | (TreeItemBase & { kind: 'room'; entry: SpaceRoomEntry })
  | (TreeItemBase & { kind: 'space'; section: SpaceSection; isOpen: boolean })
  | (TreeRowBase & { kind: 'loading' | 'empty' })
  | (TreeRowBase & { kind: 'failed'; retry: () => void });

export type SpaceTreeRoomRow = Extract<SpaceTreeRow, { kind: 'room' }>;
export type SpaceTreeSpaceRow = Extract<SpaceTreeRow, { kind: 'space' }>;

type DraftRow =
  SpaceTreeRoomRow | SpaceTreeSpaceRow | (TreeRowBase & { kind: 'end'; isEmpty: boolean });

export function useSectionOpen(
  spaceId: string,
  section: 'rooms' | 'spaces'
): [boolean, () => void] {
  const [openByPath, setOpenByPath] = useAtom(spaceTreeOpenAtom);
  const key = `${spaceId}/${section}`;
  const isOpen = openByPath[key] ?? true;
  const toggle = useCallback(
    () =>
      setOpenByPath((prev) => {
        const { [key]: open = true, ...rest } = prev;
        return open ? { ...rest, [key]: false } : rest;
      }),
    [key, setOpenByPath]
  );
  return [isOpen, toggle];
}

type SpaceItem = Extract<SpaceLevelItem, { kind: 'space' }>;
const isSpace = (item: SpaceLevelItem): item is SpaceItem => item.kind === 'space';

export function useSpaceTree(rootId: string, view: SpaceOverviewView, unknownLabel: string) {
  const isList = view === 'list';
  const queryClient = useQueryClient();
  const rooms = useAllRooms();
  const knocked = useKnockedRoomIds();
  const graph = useSpaceGraph();
  const joinedIds = useMemo(() => graph.map((s) => s.spaceId), [graph]);
  const spaceInfo = useJoinedSpaceInfo(joinedIds);
  const knownLevel = useKnownSpaceLevel();
  const [openByPath, setOpenByPath] = useAtom(spaceTreeOpenAtom);

  const local = useMemo(
    (): LocalState => ({
      roomsById: new Map(rooms.map((r) => [r.id, r])),
      knocked,
      graph,
      spaceInfo,
    }),
    [rooms, knocked, graph, spaceInfo]
  );

  const drafts: DraftRow[] = [];
  const openIds = new Set<string>();

  const itemsOf = (trail: string[]) => {
    const spaceId = trail[trail.length - 1];
    return spaceLevel(spaceId, knownLevel(spaceId), local, unknownLabel).filter(
      (item) => !isSpace(item) || !trail.includes(item.section.spaceId)
    );
  };
  const savedOpen = (trail: string[], { section }: SpaceItem): boolean | undefined =>
    openByPath[[...trail, section.spaceId].join('/')];
  const isSpaceOpen = (trail: string[], item: SpaceItem) =>
    savedOpen(trail, item) ?? trail.length === 1;

  const addRow = (
    item: SpaceLevelItem,
    trail: string[],
    depth: number,
    position: number,
    siblings: number
  ) => {
    const parentPath = trail.join('/');
    const id = isSpace(item) ? item.section.spaceId : item.entry.roomId;
    const path = `${parentPath}/${id}`;
    const parentId = trail[trail.length - 1];
    const base = { path, depth, parentId, parentPath, position, siblings };
    if (!isSpace(item)) {
      drafts.push({ ...base, ...item });
      return;
    }
    const isOpen = isSpaceOpen(trail, item);
    drafts.push({ ...base, ...item, isOpen });
    if (!isOpen) return;
    const childTrail = [...trail, id];
    const children = itemsOf(childTrail);
    addLevel(
      isList ? children.filter((child) => !isSpace(child)) : children,
      childTrail,
      depth + 1
    );
  };
  const addLevel = (items: SpaceLevelItem[], trail: string[], depth: number) => {
    const parentId = trail[trail.length - 1];
    const parentPath = trail.join('/');
    const isEmpty = items.length === 0;
    openIds.add(parentId);
    items.forEach((item, index) => addRow(item, trail, depth, index + 1, items.length));
    drafts.push({ kind: 'end', path: `${parentPath}/`, depth, parentId, parentPath, isEmpty });
  };

  const roomsBelow = (spaceIds: string[]) => {
    const roomIds = new Set<string>();
    const seen = new Set(spaceIds);
    for (const spaceId of seen) {
      const known = knownLevel(spaceId);
      for (const { roomId } of resolveSpaceChildren(spaceId, graph, known)) {
        if (isJoinedSpace(graph, roomId) || summaryIsSpace(known?.get(roomId))) seen.add(roomId);
        else roomIds.add(roomId);
      }
    }
    return roomIds;
  };
  const withNestedSpaces = (topSpaces: { item: SpaceItem; trail: string[] }[]) => {
    const found = new Map<string, { item: SpaceItem; trail: string[] }>();
    const queue = [...topSpaces];
    for (const { item, trail } of queue) {
      const { spaceId } = item.section;
      if (found.has(spaceId)) continue;
      found.set(spaceId, { item, trail });
      // Closing a space must not take away the spaces inside it, which have rows of their own
      if (!isSpaceOpen(trail, item) && savedOpen(trail, item) === undefined) continue;
      const childTrail = [...trail, spaceId];
      const nested = itemsOf(childTrail).filter(isSpace);
      queue.push(...nested.map((child) => ({ item: child, trail: childTrail })));
    }
    return [...found.values()];
  };

  const rootItems = itemsOf([rootId]);
  const topSpaces = rootItems.filter(isSpace).map((item) => ({ item, trail: [rootId] }));
  const topSpaceIds = topSpaces.map(({ item }) => item.section.spaceId);
  const roomsElsewhere = isList ? roomsBelow(topSpaceIds) : new Set<string>();
  const looseRooms = rootItems.filter(
    (item) => item.kind === 'room' && !roomsElsewhere.has(item.entry.roomId)
  );
  addLevel(looseRooms, [rootId], 0);
  const spaces = isList ? withNestedSpaces(topSpaces) : topSpaces;
  spaces.forEach(({ item, trail }, index) => addRow(item, trail, 0, index + 1, spaces.length));

  const loadedIds = [...new Set([...openIds, ...topSpaceIds])];
  const levels = useSpaceLevels(loadedIds);

  const rows = drafts.flatMap((row): SpaceTreeRow[] => {
    if (row.kind !== 'end') return [row];
    const { isEmpty, ...base } = row;
    const level = levels.get(row.parentId);
    if (level?.failed) return [{ ...base, kind: 'failed', retry: level.retry }];
    if (level?.loading) return [{ ...base, kind: 'loading' }];
    return isEmpty ? [{ ...base, kind: 'empty' }] : [];
  });

  const toggle = useCallback(
    ({ path }: SpaceTreeSpaceRow, open: boolean) =>
      setOpenByPath((prev) => ({ ...prev, [path]: open })),
    [setOpenByPath]
  );

  const staleIds = useRef(new Set<string>());
  const refresh = useThrottle(() => {
    for (const id of staleIds.current) {
      void queryClient.invalidateQueries({ queryKey: spaceHierarchyQueryKey(id) });
    }
    staleIds.current.clear();
  }, 500);
  const lastMembership = useRef(new Map<string, string>());
  useEffect(() => {
    if (rooms.length === 0 && graph.length === 0) return;
    const joined = new Set([...rooms.filter((r) => !r.isInvite).map((r) => r.id), ...joinedIds]);
    const membership = new Map(
      loadedIds.map((id) => {
        const children = childrenOf(graph, id).map((c) => c.roomId);
        const known = [...(knownLevel(id)?.keys() ?? [])].filter((child) => joined.has(child));
        return [id, [...children, '', ...known.sort()].join('|')];
      })
    );
    for (const [id, key] of membership) {
      const before = lastMembership.current.get(id);
      if (before !== undefined && before !== key) staleIds.current.add(id);
    }
    lastMembership.current = membership;
    if (staleIds.current.size > 0) refresh();
  });

  const isLoose = (row: SpaceTreeRow) => row.depth === 0 && row.kind !== 'space';
  return {
    looseRows: rows.filter(isLoose),
    spaceRows: rows.filter((row) => !isLoose(row)),
    toggle,
  };
}

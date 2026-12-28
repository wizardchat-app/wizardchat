import { useCallback, useMemo, useRef } from 'react';
import { useQueries, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { SpaceChild, SpaceNode, WizardClient } from '@wizardchat/core';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import { parentSpacesOf, useAllJoinedSpaces, useRoomDetails, useSpaceGraph } from '@/app/data';
import { compareSpaceChildren } from '@/app/features/room/roomOrder';
import { accountStorageKey } from '@/const/accountStorage';

export interface RoomSummary {
  room_id: string;
  name?: string;
  avatar_url?: string;
  topic?: string;
  canonical_alias?: string;
  num_joined_members: number;
  join_rule?: string;
  room_type?: string;
  world_readable?: boolean;
  children_count?: number;
  suggested?: boolean;
  via?: string[];
}

export function summaryIsSpace(s: RoomSummary | undefined): boolean {
  return s?.room_type === 'm.space';
}

export function summaryFromSpaceChild(child: SpaceChild): RoomSummary {
  return {
    room_id: child.id,
    name: child.name || undefined,
    avatar_url: child.avatarUrl ?? undefined,
    topic: child.topic ?? undefined,
    canonical_alias: child.canonicalAlias ?? undefined,
    num_joined_members: child.memberCount,
    join_rule: child.joinRule ?? undefined,
    room_type: child.isSpace ? 'm.space' : undefined,
    world_readable: child.worldReadable,
    children_count: child.childrenCount,
    suggested: child.suggested,
    via: child.via,
  };
}

export interface SpaceChildRef {
  roomId: string;
  via: string[];
  suggested: boolean;
  order?: string;
  ts: number;
}

export function resolveSpaceChildren(
  nodeId: string,
  graph: SpaceNode[],
  serverMap: Map<string, RoomSummary> | undefined
): SpaceChildRef[] {
  const local = graph.find((s) => s.spaceId === nodeId)?.children ?? [];

  if (local.length > 0) {
    const out: SpaceChildRef[] = [];
    const seen = new Set<string>();
    for (const child of local) {
      const roomId = child.roomId;
      if (!roomId || roomId === nodeId || seen.has(roomId)) continue;
      seen.add(roomId);
      out.push({
        roomId,
        via: child.via,
        suggested: child.suggested,
        order: child.order ?? undefined,
        ts: child.timestamp,
      });
    }
    return out.sort(compareSpaceChildren);
  }

  const out: SpaceChildRef[] = [];
  for (const summary of serverMap?.values() ?? []) {
    const roomId = summary.room_id;
    if (roomId === nodeId) continue;
    const via = summary.via ?? [];
    if (via.length === 0) continue;
    out.push({ roomId, via, suggested: summary.suggested === true, ts: 0 });
  }
  return out;
}

/** One level of the space's hierarchy, the space itself included; partial if a page failed */
async function fetchSpaceHierarchyLevel(
  spaceId: string,
  client: WizardClient,
  queryClient: QueryClient
): Promise<Map<string, RoomSummary>> {
  const { space, children, complete } = await client.nestedSpaceHierarchy(
    spaceId,
    knownParents(queryClient, spaceId)
  );
  if (!complete) console.warn('[space-hierarchy] response truncated', spaceId);
  return new Map(
    [...(space ? [space] : []), ...children].map((c) => [c.id, summaryFromSpaceChild(c)])
  );
}

const HIERARCHY_STALE_MS = 60_000;
const HIERARCHY_GC_MS = 300_000;

export const spaceHierarchyQueryKey = (spaceId: string | null) => ['spaceChildren', spaceId];

const PERSIST_KEY = 'wz_space_children';
const PERSIST_MAX_SPACES = 40;
type PersistedHierarchies = Record<string, { ts: number; rooms: RoomSummary[] }>;

function readPersistedAll(): PersistedHierarchies {
  try {
    return (JSON.parse(localStorage.getItem(accountStorageKey(PERSIST_KEY)) ?? '{}') ??
      {}) as PersistedHierarchies;
  } catch {
    return {};
  }
}

function readPersisted(spaceId: string): { ts: number; map: Map<string, RoomSummary> } | null {
  const entry = readPersistedAll()[spaceId];
  if (!entry || !Array.isArray(entry.rooms)) return null;
  return { ts: entry.ts, map: new Map(entry.rooms.map((r) => [r.room_id, r])) };
}

function persist(spaceId: string, map: Map<string, RoomSummary>): void {
  const all = readPersistedAll();
  all[spaceId] = { ts: Date.now(), rooms: [...map.values()] };
  const newest = Object.entries(all)
    .sort(([, a], [, b]) => b.ts - a.ts)
    .slice(0, PERSIST_MAX_SPACES);
  try {
    localStorage.setItem(
      accountStorageKey(PERSIST_KEY),
      JSON.stringify(Object.fromEntries(newest))
    );
  } catch {
    // Storage full: the in-memory cache still works
  }
}

function getCachedSpaceHierarchy(
  queryClient: QueryClient,
  spaceId: string
): Map<string, RoomSummary> | undefined {
  const queryKey = spaceHierarchyQueryKey(spaceId);
  const cached = queryClient.getQueryData<Map<string, RoomSummary>>(queryKey);
  if (cached) return cached;
  const stored = readPersisted(spaceId);
  if (!stored) return undefined;
  queryClient.setQueryData(queryKey, stored.map, { updatedAt: stored.ts });
  return stored.map;
}

function findCachedSummary(queryClient: QueryClient, roomId: string): RoomSummary | undefined {
  for (const [, map] of queryClient.getQueriesData<Map<string, RoomSummary>>({
    queryKey: ['spaceChildren'],
  })) {
    const found = map?.get(roomId);
    if (found) return found;
  }
  return undefined;
}

function knownParentsBySpace(queryClient: QueryClient): Map<string, string[]> {
  const levels = new Map<string, Iterable<string>>(
    Object.entries(readPersistedAll()).map(([id, { rooms }]) => [id, rooms.map((r) => r.room_id)])
  );
  for (const [key, map] of queryClient.getQueriesData<Map<string, RoomSummary>>({
    queryKey: ['spaceChildren'],
  })) {
    if (map && typeof key[1] === 'string') levels.set(key[1], map.keys());
  }
  const parentsOf = new Map<string, string[]>();
  for (const [parent, children] of levels) {
    for (const child of children) {
      if (child !== parent) parentsOf.set(child, [...(parentsOf.get(child) ?? []), parent]);
    }
  }
  return parentsOf;
}

/** The spaces above a space, outermost first: the shortest way up to `target`, or to a space that is in no other */
function pathAbove(
  spaceId: string,
  parentsOf: (id: string) => string[],
  target?: string
): string[] | null {
  const seen = new Set([spaceId]);
  const paths = [[spaceId]];
  for (const path of paths) {
    const parents = parentsOf(path[0]);
    if (target ? path[0] === target : parents.length === 0) return path.slice(0, -1);
    for (const parent of parents) {
      if (seen.has(parent)) continue;
      seen.add(parent);
      paths.push([parent, ...path]);
    }
  }
  return target ? null : paths[paths.length - 1].slice(0, -1);
}

function knownParents(queryClient: QueryClient, spaceId: string): string[] {
  const parentsBySpace = knownParentsBySpace(queryClient);
  return pathAbove(spaceId, (id) => parentsBySpace.get(id) ?? []) ?? [];
}

async function fetchAndPersist(
  client: WizardClient,
  queryClient: QueryClient,
  spaceId: string
): Promise<Map<string, RoomSummary>> {
  const map = await fetchSpaceHierarchyLevel(spaceId, client, queryClient);
  persist(spaceId, map);
  return map;
}

function loadSpaceHierarchy(
  queryClient: QueryClient,
  client: WizardClient,
  spaceId: string
): Promise<Map<string, RoomSummary>> {
  getCachedSpaceHierarchy(queryClient, spaceId);
  return queryClient.fetchQuery({
    queryKey: spaceHierarchyQueryKey(spaceId),
    queryFn: () => fetchAndPersist(client, queryClient, spaceId),
    staleTime: HIERARCHY_STALE_MS,
    gcTime: HIERARCHY_GC_MS,
    retry: 1,
  });
}

const PREFETCH_CONCURRENCY = 2;

export function prefetchSpaceHierarchies(
  queryClient: QueryClient,
  client: WizardClient,
  spaceIds: string[]
): void {
  const queue = spaceIds.filter((id) => {
    const state = queryClient.getQueryState(spaceHierarchyQueryKey(id));
    const fresh = !!state?.dataUpdatedAt && Date.now() - state.dataUpdatedAt < HIERARCHY_STALE_MS;
    return !fresh && state?.fetchStatus !== 'fetching';
  });
  const next = (): Promise<void> => {
    const id = queue.shift();
    if (!id) return Promise.resolve();
    return loadSpaceHierarchy(queryClient, client, id)
      .catch(() => {})
      .then(next);
  };
  for (let i = 0; i < PREFETCH_CONCURRENCY; i++) void next();
}

export function useKnownSpaceLevel(): (spaceId: string) => Map<string, RoomSummary> | undefined {
  const queryClient = useQueryClient();
  const stored = useRef(new Map<string, Map<string, RoomSummary> | undefined>());
  return useCallback(
    (spaceId) => {
      const loaded = queryClient.getQueryData<Map<string, RoomSummary>>(
        spaceHierarchyQueryKey(spaceId)
      );
      if (loaded) return loaded;
      if (!stored.current.has(spaceId)) {
        stored.current.set(spaceId, readPersisted(spaceId)?.map);
      }
      return stored.current.get(spaceId);
    },
    [queryClient]
  );
}

const TREE_CONCURRENCY = 4;
let activeLoads = 0;
const waitingLoads: (() => void)[] = [];

async function limited<T>(load: () => Promise<T>): Promise<T> {
  if (activeLoads >= TREE_CONCURRENCY) {
    await new Promise<void>((resolve) => waitingLoads.push(resolve));
  } else {
    activeLoads++;
  }
  try {
    return await load();
  } finally {
    const next = waitingLoads.shift();
    if (next) next();
    else activeLoads--;
  }
}

function spaceLevelQuery(client: WizardClient | null, queryClient: QueryClient, spaceId: string) {
  return {
    queryKey: spaceHierarchyQueryKey(spaceId),
    queryFn: () => limited(() => fetchAndPersist(client!, queryClient, spaceId)),
    initialData: () => readPersisted(spaceId)?.map,
    initialDataUpdatedAt: () => readPersisted(spaceId)?.ts,
    staleTime: HIERARCHY_STALE_MS,
    gcTime: HIERARCHY_GC_MS,
    retry: 1,
    enabled: !!client,
  };
}

export interface SpaceLevelState {
  failed: boolean;
  loading: boolean;
  retry: () => void;
}

export function useSpaceLevels(spaceIds: string[]): Map<string, SpaceLevelState> {
  const client = getMatrixClientOrNull();
  const queryClient = useQueryClient();
  const results = useQueries({
    queries: spaceIds.map((id) => spaceLevelQuery(client, queryClient, id)),
  });
  return new Map(
    spaceIds.map((id, i) => [
      id,
      {
        failed: results[i].isError && !results[i].data,
        loading: results[i].isPending,
        retry: () => void results[i].refetch(),
      },
    ])
  );
}

export interface JoinedSpaceInfo {
  name: string | null;
  avatarUrl: string | null;
  topic: string | null;
  memberCount: number;
}

/** Name, picture, topic and members of joined spaces (subspaces too), live */
export function useJoinedSpaceInfo(spaceIds: string[]): Map<string, JoinedSpaceInfo> {
  const spaces = useAllJoinedSpaces();
  const key = [...new Set(spaceIds)].sort().join('|');
  return useMemo(() => {
    const wanted = new Set(key.split('|'));
    const map = new Map<string, JoinedSpaceInfo>();
    for (const s of spaces) {
      if (!wanted.has(s.id)) continue;
      map.set(s.id, {
        name: s.name || null,
        avatarUrl: s.avatarUrl,
        topic: s.topic,
        memberCount: s.memberCount,
      });
    }
    return map;
  }, [spaces, key]);
}

/** The spaces above a space, outermost first, through `via` where a space is in several */
export function useSpacePath(
  spaceId: string,
  via: string | undefined
): { id: string; name: string | undefined }[] {
  const queryClient = useQueryClient();
  const graph = useSpaceGraph();
  const joined = useAllJoinedSpaces();
  const knownLevel = useKnownSpaceLevel();
  const ids = useMemo(() => {
    const cached = knownParentsBySpace(queryClient);
    const joinedIds = new Set(graph.map((s) => s.spaceId));
    const parentsOf = (id: string) => [
      ...parentSpacesOf(graph, id).filter((parent) => parent !== id),
      ...(cached.get(id) ?? []).filter((parent) => !joinedIds.has(parent)),
    ];
    const below = via && via !== spaceId ? pathAbove(spaceId, parentsOf, via) : null;
    return below
      ? [...(pathAbove(via!, parentsOf) ?? []), ...below]
      : (pathAbove(spaceId, parentsOf) ?? []);
  }, [queryClient, graph, spaceId, via]);
  return ids.map((id, i) => ({
    id,
    name:
      joined.find((s) => s.id === id)?.name ||
      knownLevel(id)?.get(id)?.name ||
      (i > 0 ? knownLevel(ids[i - 1])?.get(id)?.name : undefined),
  }));
}

export function useSpaceSummary(spaceId: string) {
  const queryClient = useQueryClient();
  const query = useQuery(spaceLevelQuery(getMatrixClientOrNull(), queryClient, spaceId));
  const isJoined = useSpaceGraph().some((s) => s.spaceId === spaceId);
  const details = useRoomDetails(isJoined ? spaceId : null);
  const cached = findCachedSummary(queryClient, spaceId);

  let summary = cached;
  if (details) {
    summary = {
      ...cached,
      room_id: spaceId,
      name: details.name ?? cached?.name,
      avatar_url: details.avatarUrl ?? cached?.avatar_url,
      topic: details.topic ?? cached?.topic,
      canonical_alias: details.canonicalAlias ?? cached?.canonical_alias,
      num_joined_members: details.memberCount,
      room_type: 'm.space',
    };
  } else if (!summary && query.data?.size) {
    summary = { room_id: spaceId, num_joined_members: 0, room_type: 'm.space' };
  }
  return {
    summary,
    memberCount: cached?.num_joined_members ?? details?.memberCount ?? 0,
    isLoading: query.isLoading,
    error: query.error,
  };
}

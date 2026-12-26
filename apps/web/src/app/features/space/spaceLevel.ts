import type { RoomSummary as CoreRoomSummary, SpaceNode } from '@wizardchat/core';
import {
  resolveSpaceChildren,
  summaryIsSpace,
  type JoinedSpaceInfo,
  type RoomSummary,
} from './spaceHierarchy';

export interface SpaceRoomEntry {
  room: CoreRoomSummary | null;
  roomId: string;
  name: string;
  avatarMxc: string | null;
  topic: string | null;
  memberCount: number;
  isJoined: boolean;
  isKnocking: boolean;
  joinRule?: string;
  viaServers: string[];
  isSuggested?: boolean;
}

export interface SpaceSection {
  spaceId: string;
  parentId: string;
  spaceName: string;
  spaceAvatarMxc: string | null;
  topic: string | null;
  isJoined: boolean;
  isSuggested?: boolean;
  viaServers: string[];
  memberCount: number;
}

export interface LocalState {
  roomsById: Map<string, CoreRoomSummary>;
  knocked: ReadonlySet<string>;
  graph: SpaceNode[];
  spaceInfo?: Map<string, JoinedSpaceInfo>;
}

const NO_SUMMARIES: Map<string, RoomSummary> = new Map();

export const isJoinedSpace = (graph: SpaceNode[], id: string) =>
  graph.some((s) => s.spaceId === id);

function buildRoomEntryFromSummary(
  childId: string,
  viaServers: string[],
  summaryMap: Map<string, RoomSummary>,
  local: LocalState,
  unknownLabel: string,
  isSuggested?: boolean
): SpaceRoomEntry | null {
  const room = local.roomsById.get(childId);

  if (room && !room.isInvite) {
    if (room.isTombstoned) return null;
    return {
      room,
      roomId: childId,
      name: room.name ?? unknownLabel,
      avatarMxc: room.avatarUrl ?? null,
      topic: room.topic,
      memberCount: room.memberCount,
      isJoined: true,
      isKnocking: false,
      viaServers,
      isSuggested,
    };
  }

  if (local.knocked.has(childId)) {
    const summary = summaryMap.get(childId);
    return {
      room: null,
      roomId: childId,
      name: summary?.name ?? unknownLabel,
      avatarMxc: summary?.avatar_url ?? null,
      topic: summary?.topic ?? null,
      memberCount: 0,
      isJoined: false,
      isKnocking: true,
      viaServers,
      isSuggested: isSuggested ?? summary?.suggested,
    };
  }

  const summary = summaryMap.get(childId);
  if (!summary) return null;

  const joinRule = summary.join_rule;
  if (
    joinRule !== 'public' &&
    joinRule !== 'knock' &&
    joinRule !== 'restricted' &&
    joinRule !== 'knock_restricted'
  ) {
    return null;
  }

  return {
    room: room ?? null,
    roomId: childId,
    name: summary.name ?? room?.name ?? unknownLabel,
    avatarMxc: summary.avatar_url ?? room?.avatarUrl ?? null,
    topic: summary.topic ?? null,
    memberCount: summary.num_joined_members,
    isJoined: false,
    isKnocking: false,
    joinRule,
    viaServers,
    isSuggested: isSuggested ?? summary.suggested,
  };
}

export type SpaceLevelItem =
  { kind: 'room'; entry: SpaceRoomEntry } | { kind: 'space'; section: SpaceSection };

export function spaceLevel(
  parentId: string,
  summaryMap: Map<string, RoomSummary> | undefined,
  local: LocalState,
  unknownLabel: string
): SpaceLevelItem[] {
  const items: SpaceLevelItem[] = [];

  for (const { roomId: childId, via, suggested } of resolveSpaceChildren(
    parentId,
    local.graph,
    summaryMap
  )) {
    const summ = summaryMap?.get(childId);
    const joined = isJoinedSpace(local.graph, childId);
    const isSubSpace = joined || (summ != null ? summaryIsSpace(summ) : false);

    if (isSubSpace) {
      const info = local.spaceInfo?.get(childId);
      items.push({
        kind: 'space',
        section: {
          spaceId: childId,
          parentId,
          spaceName: info?.name ?? summ?.name ?? unknownLabel,
          spaceAvatarMxc: info?.avatarUrl ?? summ?.avatar_url ?? null,
          topic: info?.topic ?? summ?.topic ?? null,
          isJoined: joined,
          isSuggested: suggested || summ?.suggested,
          viaServers: via.length > 0 ? via : (summ?.via ?? []),
          memberCount: summ?.num_joined_members ?? info?.memberCount ?? 0,
        },
      });
      continue;
    }

    const entry = buildRoomEntryFromSummary(
      childId,
      via.length > 0 ? via : (summ?.via ?? []),
      summaryMap ?? NO_SUMMARIES,
      local,
      unknownLabel,
      suggested || summ?.suggested
    );
    if (entry) items.push({ kind: 'room', entry });
  }

  return items;
}

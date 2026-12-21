import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSetAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { PublicRoom, WizardClient } from '@wizardchat/core';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import { useAllRooms, useJoinedSpaces, useKnockedRoomIds, useSpaceGraph } from '@/app/data';
import { currentRoomIdAtom, exploreOpenAtom } from '@/app/store/atoms';
import { useToast } from '@/app/hooks/useToast';
import { getErrorMessage } from '@/util/error';
import { formatUserId, viaServersFor } from '@/util/matrix';
import { roomPath, type RoomPreviewRequest } from './roomPreviewAtom';

export type PreviewMembership = 'joined' | 'invited' | 'knocked' | 'none';
export type PreviewAction = 'join' | 'knock' | 'accept' | 'decline' | 'block';
export type PreviewFinish = 'navigated' | 'declined';

function homeDomainOf(client: WizardClient | null): string | null {
  return client?.userId()?.split(':').slice(1).join(':') || null;
}

function resolveVia(idOrAlias: string, via: string[] | undefined, homeDomain: string | null) {
  return via && via.length > 0 ? via : viaServersFor(idOrAlias, homeDomain).viaServers;
}

function previewQueryKey(idOrAlias: string, via: string[]) {
  return ['roomPreview', idOrAlias, via] as const;
}

function usePreviewQuery(idOrAlias: string, via: string[], enabled: boolean) {
  const client = getMatrixClientOrNull();
  return useQuery({
    queryKey: previewQueryKey(idOrAlias, via),
    queryFn: () => client!.roomPreview(idOrAlias, via.length > 0 ? via : null),
    enabled: enabled && !!client && !!idOrAlias,
    staleTime: 0,
    retry: 1,
  });
}

function useLocalJoinedIds(): Set<string> {
  const rooms = useAllRooms();
  const spaces = useJoinedSpaces();
  const graph = useSpaceGraph();
  return useMemo(
    () =>
      new Set([
        ...rooms.filter((r) => !r.isInvite).map((r) => r.id),
        ...spaces.map((s) => s.id),
        ...graph.map((s) => s.spaceId),
      ]),
    [rooms, spaces, graph]
  );
}

export function useRoomRoutePreview(
  roomId: string | null,
  syncReady: boolean
): 'none' | 'pending' | 'show' {
  const client = getMatrixClientOrNull();
  const joinedIds = useLocalJoinedIds();
  const id = roomId ?? '';
  const via = useMemo(() => resolveVia(id, undefined, homeDomainOf(client)), [id, client]);
  const joinedLocally = joinedIds.has(id);
  const enabled = syncReady && !!roomId && !joinedLocally;
  const query = usePreviewQuery(id, via, enabled);
  if (!enabled) return 'none';
  if (query.isPending) return 'pending';
  return query.data?.membership === 'joined' ? 'none' : 'show';
}

export function useRoomPreview(
  request: RoomPreviewRequest,
  onFinish: (reason: PreviewFinish) => void
) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const client = getMatrixClientOrNull();
  const setExploreOpen = useSetAtom(exploreOpenAtom);
  const setCurrentRoomId = useSetAtom(currentRoomIdAtom);
  const rooms = useAllRooms();
  const knockedIds = useKnockedRoomIds();
  const joinedIds = useLocalJoinedIds();
  const [busy, setBusy] = useState<PreviewAction | null>(null);
  const [knockSent, setKnockSent] = useState(false);

  const { idOrAlias, initial } = request;
  const homeDomain = homeDomainOf(client);
  const via = useMemo(
    () => resolveVia(idOrAlias, request.via, homeDomain),
    [idOrAlias, request.via, homeDomain]
  );

  const query = usePreviewQuery(idOrAlias, via, true);
  const data: PublicRoom | null = query.data ?? initial ?? null;
  const roomId = data?.id ?? (idOrAlias.startsWith('!') ? idOrAlias : null);
  const local = roomId ? (rooms.find((r) => r.id === roomId) ?? null) : null;

  const fetched = query.data?.membership ?? null;
  let membership: PreviewMembership = 'none';
  if (roomId && joinedIds.has(roomId)) membership = 'joined';
  else if (knockSent) membership = 'knocked';
  else if (fetched === 'joined' || fetched === 'invited' || fetched === 'knocked') {
    membership = fetched;
  } else if (local?.isInvite) membership = 'invited';
  else if (roomId && knockedIds.has(roomId)) membership = 'knocked';

  const isSpace = data?.isSpace ?? local?.isSpace ?? false;
  const isDirect = !!(data?.isDirect || local?.isDirect);
  const alias =
    data?.alias ?? local?.canonicalAlias ?? (idOrAlias.startsWith('#') ? idOrAlias : null);
  const name = data?.name || local?.name || alias || roomId || idOrAlias;
  const topic = data?.topic ?? local?.topic ?? null;
  const avatarUrl = data?.avatarUrl ?? local?.avatarUrl ?? null;
  const memberCount = data?.memberCount ?? local?.memberCount ?? 0;
  const joinRule = data?.joinRule ?? null;
  const canKnock = joinRule === 'knock' || joinRule === 'knock_restricted';
  const loading = query.isPending && !data && !local;
  const failed = query.isError && !data;

  const inviteInfo = useQuery({
    queryKey: ['inviteInfo', roomId],
    queryFn: () => client!.inviteInfo(roomId!),
    enabled: !!client && !!roomId && membership === 'invited',
    staleTime: Infinity,
  });
  const inviter = inviteInfo.data
    ? {
        id: inviteInfo.data.inviterId,
        name: inviteInfo.data.inviterName ?? formatUserId(inviteInfo.data.inviterId),
        avatarUrl: inviteInfo.data.inviterAvatar,
        reason: inviteInfo.data.reason,
      }
    : null;
  const sharesRoom = useQuery({
    queryKey: ['sharesRoomWith', inviter?.id],
    queryFn: () => client!.sharesRoomWith(inviter!.id),
    enabled: !!client && !!inviter,
    staleTime: 60_000,
  });
  const noMutualRooms = sharesRoom.data === false;

  const [sawInvite, setSawInvite] = useState(false);
  if (local?.isInvite && !sawInvite) setSawInvite(true);
  const inviteGone = sawInvite && !local;
  useEffect(() => {
    if (inviteGone) onFinish('declined');
  }, [inviteGone, onFinish]);

  const hierarchy = useQuery({
    queryKey: ['roomPreviewHierarchy', roomId],
    queryFn: () => client!.spaceHierarchy(roomId!),
    enabled: !!client && !!roomId && isSpace,
    retry: false,
    staleTime: 60_000,
  });
  const children = hierarchy.isError
    ? null
    : (hierarchy.data?.children.filter((c) => c.id !== roomId) ?? null);

  const markJoined = () => {
    queryClient.setQueryData<PublicRoom>(previewQueryKey(idOrAlias, via), (old) =>
      old ? { ...old, membership: 'joined' } : old
    );
  };

  const goTo = (id: string, space: boolean, direct: boolean) => {
    setExploreOpen(false);
    if (!space) setCurrentRoomId(id);
    navigate(roomPath(id, space, direct));
    onFinish('navigated');
  };

  const run = async (action: PreviewAction, fn: () => Promise<void>, errorKey: string) => {
    if (!client || busy) return;
    setBusy(action);
    try {
      await fn();
    } catch (err) {
      toast.error(t(errorKey, { error: getErrorMessage(err) }));
    } finally {
      setBusy(null);
    }
  };

  const open = () => {
    if (roomId) goTo(roomId, isSpace, isDirect);
  };

  const join = () =>
    run(
      'join',
      async () => {
        const targets = [...new Set([idOrAlias, alias, roomId].filter((x): x is string => !!x))];
        let joinedId: string | null = null;
        let lastErr: unknown;
        for (const target of targets) {
          const servers = [...new Set([...via, ...viaServersFor(target, homeDomain).viaServers])];
          try {
            joinedId = await client!.join(target, servers.length > 0 ? servers : null);
            break;
          } catch (err) {
            lastErr = err;
          }
        }
        if (!joinedId) throw lastErr;
        markJoined();
        let space = isSpace;
        let direct = isDirect;
        if (!data) {
          const details = await client!.roomDetails(joinedId).catch(() => null);
          space = !!details?.isSpace;
          direct = !!details?.isDirect;
        }
        goTo(joinedId, space, direct);
      },
      'common.joinFailed'
    );

  const knock = () =>
    run(
      'knock',
      async () => {
        await client!.knock(roomId ?? idOrAlias, null, via);
        setKnockSent(true);
      },
      'explore.knockFailed'
    );

  const accept = () =>
    run(
      'accept',
      async () => {
        await client!.acceptInvite(roomId!);
        markJoined();
        goTo(roomId!, isSpace, isDirect);
      },
      'common.joinFailed'
    );

  const decline = () =>
    run(
      'decline',
      async () => {
        await client!.declineInvite(roomId!);
        toast.success(t('roomPreview.declined'));
        onFinish('declined');
      },
      'invite.declineFailed'
    );

  const declineAndBlock = (options: {
    ignore: boolean;
    reportUser: boolean;
    reportRoom: boolean;
    reason: string;
  }) =>
    run(
      'block',
      async () => {
        let userError: unknown = null;
        let roomError: unknown = null;
        if (options.reportUser && inviter) {
          await client!.reportUser(inviter.id, options.reason).catch((err) => {
            userError = err;
          });
        }
        if (options.reportRoom) {
          await client!.reportRoom(roomId!, options.reason).catch((err) => {
            roomError = err;
          });
        }
        await client!.declineInvite(roomId!);
        if (options.ignore && inviter) await client!.ignoreUser(inviter.id);
        if (userError && roomError) {
          toast.error(t('roomPreview.reportsFailed', { error: getErrorMessage(userError) }));
        } else if (userError) {
          toast.error(t('profile.reportUserFailed', { error: getErrorMessage(userError) }));
        } else if (roomError) {
          toast.error(t('room.reportRoomFailed', { error: getErrorMessage(roomError) }));
        } else {
          toast.success(t('roomPreview.declined'));
        }
        onFinish('declined');
      },
      'invite.declineFailed'
    );

  return {
    client,
    idOrAlias,
    name,
    alias: alias && alias !== name ? alias : null,
    topic,
    avatarUrl,
    memberCount,
    isSpace,
    isDirect,
    joinRule,
    canKnock,
    membership,
    inviter,
    noMutualRooms,
    children,
    childrenLoading: isSpace && hierarchy.isPending && hierarchy.fetchStatus !== 'idle',
    loading,
    failed,
    busy,
    open,
    join,
    knock,
    accept,
    decline,
    declineAndBlock,
  };
}

export type RoomPreviewState = ReturnType<typeof useRoomPreview>;

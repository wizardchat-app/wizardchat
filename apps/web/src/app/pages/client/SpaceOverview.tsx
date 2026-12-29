import { useCallback, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import type { WizardClient } from '@wizardchat/core';
import { useTranslation } from 'react-i18next';
import {
  UserPlusIcon,
  GearIcon,
  UsersIcon,
  XIcon,
  CubeIcon,
  StackIcon,
  HashStraightIcon,
  PushPinIcon,
  StarIcon,
} from '@phosphor-icons/react';
import { SignOutIcon } from '@/app/components/icons/directional';
import { Avatar } from '@/app/components/Avatar';
import { Button } from '@/app/components/Button';
import {
  currentRoomIdAtom,
  currentSpaceIdAtom,
  createRoomOpenAtom,
  createSpaceOpenAtom,
  addRoomToSpaceAtom,
  roomSettingsRoomIdAtom,
  spaceSettingsRoomIdAtom,
  spaceMembersPanelOpenAtom,
  spaceOverviewViewAtom,
  pinnedSubSpacesAtom,
} from '@/app/store/atoms';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import {
  childrenOf,
  queryKeys,
  useAllJoinedSpaces,
  useRoomDetails,
  useSpaceGraph,
} from '@/app/data';
import { useQueryClient } from '@tanstack/react-query';
import { FormattedTopic } from '@/app/features/room/roomsettings/TopicEditor';
import { useSpaceSummary } from '@/app/features/space/spaceHierarchy';
import type { SpaceRoomEntry, SpaceSection } from '@/app/features/space/spaceLevel';
import { SpaceUpgradeNotice } from '@/app/features/space/SpaceUpgradeNotice';
import { useViewSwitchMotion } from '@/app/features/space/useViewSwitchMotion';
import { useRoomActions } from './hooks/useRoomActions';
import { useToast } from '@/app/hooks/useToast';
import type { ContextMenuItem } from '@/app/features/contextMenu/contextMenuAtom';
import { getErrorMessage } from '@/util/error';
import { useCanSendState } from '@/app/hooks/useCanSendState';
import { AddButton, LoadingRows, type SpaceOverviewActions } from './SpaceOverviewRows';
import { SpacePath } from './SpacePath';
import { SpaceTree } from './SpaceTree';
import { SpaceViewSwitch } from './SpaceViewSwitch';
import * as css from './SpaceOverview.css';

const SPACE_CHILD = 'm.space.child';

interface SpaceOverviewProps {
  spaceId: string;
}

export function SpaceOverview({ spaceId }: SpaceOverviewProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const openedFrom = (useLocation().state as { openedFrom?: string } | null)?.openedFrom;
  const client = getMatrixClientOrNull();
  const [joiningRooms, setJoiningRooms] = useState(() => new Set<string>());
  const toast = useToast();
  const { summary: spaceSummary, memberCount, isLoading, error } = useSpaceSummary(spaceId);
  const [, setCurrentRoomId] = useAtom(currentRoomIdAtom);
  const currentSpaceId = useAtomValue(currentSpaceIdAtom);
  const setCreateRoomOpen = useSetAtom(createRoomOpenAtom);
  const setCreateSpaceOpen = useSetAtom(createSpaceOpenAtom);
  const setAddRoomToSpace = useSetAtom(addRoomToSpaceAtom);
  const [pinnedSubSpacesArr, setPinnedSubSpacesArr] = useAtom(pinnedSubSpacesAtom);
  const pinnedSubSpaces = useMemo(() => new Set(pinnedSubSpacesArr), [pinnedSubSpacesArr]);
  const setSpaceSettings = useSetAtom(spaceSettingsRoomIdAtom);
  const setRoomSettings = useSetAtom(roomSettingsRoomIdAtom);
  const roomActions = useRoomActions();
  const toggleMembersPanel = useSetAtom(spaceMembersPanelOpenAtom);
  const view = useAtomValue(spaceOverviewViewAtom);
  const { containerRef, rememberRows } = useViewSwitchMotion(view);

  const queryClient = useQueryClient();
  const graph = useSpaceGraph();
  const joinedSpaces = useAllJoinedSpaces();
  const isJoined = graph.some((s) => s.spaceId === spaceId);
  const space = useRoomDetails(isJoined ? spaceId : null);
  const topLevel = joinedSpaces.find((s) => s.id === spaceId);
  const spaceName = space?.name ?? topLevel?.name ?? spaceId;
  const spaceAvatarMxc = space?.avatarUrl ?? topLevel?.avatarUrl ?? null;

  const spaceTopic = space?.topic?.trim();

  const selectRoom = useCallback(
    (roomId: string) => {
      setCurrentRoomId(roomId);
      navigate(`/r/${encodeURIComponent(roomId)}`);
    },
    [setCurrentRoomId, navigate]
  );

  const openSpace = useCallback(
    (targetSpaceId: string, from: string) => {
      navigate(`/space/${encodeURIComponent(targetSpaceId)}`, { state: { openedFrom: from } });
    },
    [navigate]
  );
  const selectSpace = useCallback(
    (targetSpaceId: string) => openSpace(targetSpaceId, spaceId),
    [openSpace, spaceId]
  );

  const handleAddRoom = useCallback(
    (targetSpaceId: string, targetSpaceName: string) => {
      setCreateRoomOpen({ open: true, spaceId: targetSpaceId, spaceName: targetSpaceName });
    },
    [setCreateRoomOpen]
  );

  const handleAddExistingRoom = useCallback(
    (targetSpaceId: string, targetSpaceName: string) => {
      setAddRoomToSpace({ open: true, spaceId: targetSpaceId, spaceName: targetSpaceName });
    },
    [setAddRoomToSpace]
  );

  const handleAddExistingSubSpace = useCallback(
    (targetSpaceId: string, targetSpaceName: string) => {
      setAddRoomToSpace({
        open: true,
        spaceId: targetSpaceId,
        spaceName: targetSpaceName,
        type: 'subspace',
      });
    },
    [setAddRoomToSpace]
  );

  const handleAddSubSpace = useCallback(
    (targetSpaceId: string, targetSpaceName: string) => {
      setCreateSpaceOpen({
        open: true,
        parentSpaceId: targetSpaceId,
        parentSpaceName: targetSpaceName,
      });
    },
    [setCreateSpaceOpen]
  );

  const buildAddMenu = useCallback(
    (targetSpaceId: string, targetSpaceName: string): ContextMenuItem[] => [
      {
        label: t('room.create.title'),
        icon: <HashStraightIcon size={16} />,
        onClick: () => handleAddRoom(targetSpaceId, targetSpaceName),
      },
      {
        label: t('space.addExistingRoom'),
        icon: <CubeIcon size={16} />,
        onClick: () => handleAddExistingRoom(targetSpaceId, targetSpaceName),
      },
      {
        divider: true,
        label: '',
        onClick: () => {},
      },
      {
        label: t('space.createSubspace'),
        icon: <StackIcon size={16} />,
        onClick: () => handleAddSubSpace(targetSpaceId, targetSpaceName),
      },
      {
        label: t('space.addExistingSubSpace'),
        icon: <StackIcon size={16} />,
        onClick: () => handleAddExistingSubSpace(targetSpaceId, targetSpaceName),
      },
    ],
    [t, handleAddRoom, handleAddExistingRoom, handleAddSubSpace, handleAddExistingSubSpace]
  );

  const handleInvite = useCallback(() => {
    roomActions.inviteToRoom({ roomId: spaceId, name: spaceName, isSpace: true });
  }, [roomActions, spaceId, spaceName]);

  const handleSettings = useCallback(() => {
    setSpaceSettings(spaceId);
  }, [setSpaceSettings, spaceId]);

  const canSendSpaceState = useCanSendState(isJoined ? spaceId : null);
  const canAddRoom = canSendSpaceState(SPACE_CHILD);

  const handleRemoveFromSpace = useCallback(
    async (childId: string, parentSpaceId: string) => {
      if (!client) return;
      try {
        await client.removeFromSpace(parentSpaceId, childId);
        void queryClient.invalidateQueries({ queryKey: queryKeys.spaceChildren(parentSpaceId) });
      } catch (err) {
        toast.error(t('common.error', { error: getErrorMessage(err) }));
      }
    },
    [client, toast, t, queryClient]
  );

  const handleToggleSuggested = useCallback(
    async (childId: string, parentSpaceId: string) => {
      if (!client) return;
      const existing = childrenOf(graph, parentSpaceId).find((c) => c.roomId === childId);
      if (!existing) return;
      try {
        await client.updateSpaceChild(parentSpaceId, childId, !existing.suggested, null, false);
        void queryClient.invalidateQueries({ queryKey: queryKeys.spaceChildren(parentSpaceId) });
      } catch (err) {
        toast.error(t('common.error', { error: getErrorMessage(err) }));
      }
    },
    [client, graph, toast, t, queryClient]
  );

  const buildRoomMenu = useCallback(
    (
      entry: SpaceRoomEntry,
      parentSpaceId: string,
      canEditParent: boolean,
      moveItems: ContextMenuItem[]
    ): ContextMenuItem[] => {
      const items: ContextMenuItem[] = [
        {
          label: t('common.invite'),
          icon: <UserPlusIcon size={16} />,
          onClick: () =>
            roomActions.inviteToRoom({
              roomId: entry.roomId,
              name: entry.name,
              isSpace: false,
            }),
        },
        {
          label: t('common.settings'),
          icon: <GearIcon size={16} />,
          onClick: () => setRoomSettings(entry.roomId),
        },
      ];
      if (canEditParent) {
        items.push({
          label: entry.isSuggested ? t('space.unsetSuggested') : t('space.setSuggested'),
          icon: <StarIcon size={16} weight={entry.isSuggested ? 'fill' : 'regular'} />,
          onClick: () => handleToggleSuggested(entry.roomId, parentSpaceId),
        });
        items.push(...moveItems);
      }
      items.push({ divider: true, label: '', onClick: () => {} });
      if (canEditParent) {
        items.push({
          label: t('space.removeRoom'),
          icon: <XIcon size={16} />,
          danger: true,
          onClick: () => handleRemoveFromSpace(entry.roomId, parentSpaceId),
        });
      }
      items.push({
        label: t('room.leaveRoom'),
        icon: <SignOutIcon size={16} />,
        danger: true,
        onClick: () => roomActions.leaveRoom(entry.roomId, entry.name),
      });
      return items;
    },
    [t, roomActions, setRoomSettings, handleRemoveFromSpace, handleToggleSuggested]
  );

  const buildSubSpaceMenu = useCallback(
    (
      section: SpaceSection,
      canEditParent: boolean,
      moveItems: ContextMenuItem[]
    ): ContextMenuItem[] => {
      const isPinned = pinnedSubSpaces.has(section.spaceId);
      const items: ContextMenuItem[] = [
        {
          label: isPinned ? t('space.unpinFromSidebar') : t('space.pinToSidebar'),
          icon: <PushPinIcon size={16} weight={isPinned ? 'fill' : 'regular'} />,
          onClick: () => {
            setPinnedSubSpacesArr((prev) => {
              const next = new Set(prev);
              if (isPinned) {
                next.delete(section.spaceId);
              } else {
                next.add(section.spaceId);
              }
              return Array.from(next);
            });
          },
        },
        {
          label: t('common.invite'),
          icon: <UserPlusIcon size={16} />,
          onClick: () =>
            roomActions.inviteToRoom({
              roomId: section.spaceId,
              name: section.spaceName,
              isSpace: true,
            }),
        },
        {
          label: t('common.settings'),
          icon: <GearIcon size={16} />,
          onClick: () => setSpaceSettings(section.spaceId),
        },
      ];
      if (canEditParent) {
        items.push({
          label: section.isSuggested ? t('space.unsetSuggested') : t('space.setSuggested'),
          icon: <StarIcon size={16} weight={section.isSuggested ? 'fill' : 'regular'} />,
          onClick: () => handleToggleSuggested(section.spaceId, section.parentId),
        });
        items.push(...moveItems);
      }
      items.push({ divider: true, label: '', onClick: () => {} });
      if (canEditParent) {
        items.push({
          label: t('space.removeRoom'),
          icon: <XIcon size={16} />,
          danger: true,
          onClick: () => handleRemoveFromSpace(section.spaceId, section.parentId),
        });
      }
      items.push({
        label: t('space.leave'),
        icon: <SignOutIcon size={16} />,
        danger: true,
        onClick: () => roomActions.leaveSpace(section.spaceId, section.spaceName),
      });
      return items;
    },
    [
      t,
      roomActions,
      setSpaceSettings,
      handleRemoveFromSpace,
      handleToggleSuggested,
      pinnedSubSpaces,
      setPinnedSubSpacesArr,
    ]
  );

  const whileJoining = useCallback(
    async (roomId: string, join: (client: WizardClient) => Promise<unknown>) => {
      if (!client) return;
      setJoiningRooms((prev) => new Set(prev).add(roomId));
      try {
        await join(client);
      } catch (err) {
        toast.error(t('common.error', { error: getErrorMessage(err) }));
      } finally {
        setJoiningRooms((prev) => {
          const next = new Set(prev);
          next.delete(roomId);
          return next;
        });
      }
    },
    [client, toast, t]
  );
  const handleJoin = (roomId: string, viaServers: string[]) =>
    whileJoining(roomId, (c) => c.join(roomId, viaServers.length > 0 ? viaServers : null));
  const handleKnock = (roomId: string, viaServers: string[]) =>
    whileJoining(roomId, (c) => c.knock(roomId, null, viaServers));

  const actions: SpaceOverviewActions = {
    joiningRooms,
    onSelect: selectRoom,
    onJoin: handleJoin,
    onKnock: handleKnock,
    onOpenSubSpace: selectSpace,
    buildRoomMenu,
    buildSubSpaceMenu,
    buildAddMenu,
  };

  const path = (
    <SpacePath
      spaceId={spaceId}
      name={isJoined ? spaceName : (spaceSummary?.name ?? t('common.unknown'))}
      openedFrom={openedFrom}
      onOpen={openSpace}
    />
  );

  if (!isJoined) {
    // Space not joined locally (not a member, or only invited). Skeleton only
    // while the hierarchy query is still running; afterwards show a preview +
    // join prompt.
    if (isLoading) {
      return (
        <div className={css.container}>
          <div className={css.pageScroll}>
            <div className={css.pageContent}>
              {path}
              <div className={css.skeletonHeader}>
                <div className={css.skeletonAvatarCircle} />
                <div className={css.skeletonLineWide} />
                <div className={css.skeletonLineShort} />
                <div className={css.skeletonActions}>
                  <div className={css.skeletonButton} />
                  <div className={css.skeletonButton} />
                </div>
              </div>
              <LoadingRows rooms={5} />
            </div>
          </div>
        </div>
      );
    }

    if (!spaceSummary) {
      return (
        <div className={css.container}>
          <div className={css.pageScroll}>
            <div className={css.pageContent}>
              {path}
              <div className={css.noPreviewScreen}>
                <div className={css.noPreviewText}>{t('space.noPreview')}</div>
                <Button
                  variant="primary"
                  loading={joiningRooms.has(spaceId)}
                  onClick={() => handleJoin(spaceId, [])}
                >
                  {t('common.join')}
                </Button>
              </div>
            </div>
          </div>
        </div>
      );
    }
  }

  return (
    <div className={css.container}>
      {isJoined && spaceId !== currentSpaceId && <SpaceUpgradeNotice spaceId={spaceId} />}
      <div className={css.pageScroll}>
        <div className={css.pageContent}>
          {path}
          <div className={css.spaceHeader}>
            {isJoined ? (
              <>
                <Avatar
                  name={spaceName}
                  id={spaceId}
                  mxcUrl={spaceAvatarMxc}
                  client={client ?? undefined}
                  size="xl"
                  square
                />
                <div className={css.spaceInfo}>
                  <h2 className={css.spaceName}>{spaceName}</h2>
                  {memberCount > 0 && (
                    <div className={css.spaceMeta}>
                      {memberCount.toLocaleString()} {t('common.members').toLowerCase()}
                    </div>
                  )}
                  {client && spaceTopic && (
                    <FormattedTopic
                      client={client}
                      topic={spaceTopic}
                      html={space?.topicHtml}
                      className={css.spaceTopic}
                    />
                  )}
                </div>
                <div className={css.spaceActions}>
                  <Button variant="secondary" size="sm" onClick={handleInvite}>
                    <UserPlusIcon size={16} />
                    {t('common.invite')}
                  </Button>
                  <Button variant="secondary" size="sm" onClick={handleSettings}>
                    <GearIcon size={16} />
                    {t('common.settings')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => toggleMembersPanel((v) => !v)}
                  >
                    <UsersIcon size={16} />
                    {t('common.members')}
                  </Button>
                </div>
              </>
            ) : spaceSummary ? (
              <>
                <Avatar
                  name={spaceSummary.name ?? spaceId}
                  id={spaceId}
                  mxcUrl={spaceSummary.avatar_url ?? null}
                  client={client ?? undefined}
                  size="xl"
                  square
                />
                <div className={css.spaceInfo}>
                  <h2 className={css.spaceName}>{spaceSummary.name ?? spaceId}</h2>
                  {spaceSummary.num_joined_members > 0 && (
                    <div className={css.spaceMeta}>
                      {spaceSummary.num_joined_members.toLocaleString()}{' '}
                      {t('common.members').toLowerCase()}
                    </div>
                  )}
                  {client && spaceSummary.topic && (
                    <FormattedTopic
                      client={client}
                      topic={spaceSummary.topic}
                      html={null}
                      className={css.spaceTopic}
                    />
                  )}
                </div>
                <div className={css.spaceActions}>
                  <Button
                    variant="primary"
                    loading={joiningRooms.has(spaceId)}
                    onClick={() => handleJoin(spaceId, spaceSummary.via ?? [])}
                  >
                    {t('common.join')}
                  </Button>
                </div>
              </>
            ) : null}
          </div>
          {error && (
            <div className={css.errorBanner} role="alert">
              {t('common.error', { error: getErrorMessage(error) })}
            </div>
          )}
          {isLoading && <LoadingRows rooms={4} />}
          {!isLoading && (
            <div ref={containerRef}>
              <div className={css.viewBar}>
                <SpaceViewSwitch onBeforeSwitch={rememberRows} />
                {canAddRoom && <AddButton buildMenu={() => buildAddMenu(spaceId, spaceName)} />}
              </div>
              <SpaceTree key={spaceId} spaceId={spaceId} view={view} {...actions} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

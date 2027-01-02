import { useEffect } from 'react';
import { useSetAtom } from 'jotai';
import { replaceEqualDeep, useQueryClient } from '@tanstack/react-query';
import type { SyncState, WizardClient } from '@wizardchat/core';
import { applyDiffs } from '@/core/listDiff';
import { invalidateImagePacks } from '@/app/hooks/useUserPacks';
import {
  gifFavouritesAtom,
  recentEmojiAtom,
  roomSectionOrderAtom,
  roomSectionsAtom,
  roomsAtom,
  roomTagNamesAtom,
  spaceGraphAtom,
  spacesAtom,
  syncReadyAtom,
  syncStateAtom,
} from './atoms';

const SYNC_RESTART_DELAY_MS = 3000;
const STALE_QUERIES_DELAY_MS = 300;

const STOPPED_STATES = new Set<SyncState>(['error', 'offline']);

/** Which cached queries a state event type makes stale */
function staleQueries(roomId: string, eventType: string): unknown[][] {
  if (eventType === 'm.room.member')
    return [
      ['members', roomId],
      ['membersIn', roomId],
      ['roleHoldersOutside', roomId],
    ];
  const keys: unknown[][] = [['roomSettings', roomId]];
  if (eventType === 'm.room.power_levels') {
    keys.push(['roomVersionInfo', roomId]);
    keys.push(['members', roomId], ['roomRoles', roomId], ['roleHoldersOutside', roomId]);
  }
  if (eventType === 'in.cinny.room.power_level_tags') keys.push(['roomRoles', roomId]);
  if (eventType === 'm.widget' || eventType === 'im.vector.modular.widgets')
    keys.push(['widgets', roomId]);
  if (eventType === 'm.room.tombstone') keys.push(['roomVersionInfo', roomId]);
  if (eventType === 'm.space.child') keys.push(['spaceChildren', roomId]);
  return keys;
}

/** Mirrors the core's live room list, spaces, sections and sync state into atoms */
export function DataSync({ client }: { client: WizardClient }) {
  const setRooms = useSetAtom(roomsAtom);
  const setSpaces = useSetAtom(spacesAtom);
  const setGraph = useSetAtom(spaceGraphAtom);
  const setSyncState = useSetAtom(syncStateAtom);
  const setReady = useSetAtom(syncReadyAtom);
  const setSections = useSetAtom(roomSectionsAtom);
  const setSectionOrder = useSetAtom(roomSectionOrderAtom);
  const setTagNames = useSetAtom(roomTagNamesAtom);
  const setRecentEmoji = useSetAtom(recentEmojiAtom);
  const setGifFavourites = useSetAtom(gifFavouritesAtom);
  const queryClient = useQueryClient();

  useEffect(() => {
    let graphTimer: ReturnType<typeof setTimeout> | undefined;
    // The space graph comes from local state; refresh it shortly after rooms or spaces change
    const refreshGraph = () => {
      clearTimeout(graphTimer);
      graphTimer = setTimeout(
        () =>
          void client
            .spaceGraph()
            .then((graph) => setGraph((prev) => replaceEqualDeep(prev, graph)))
            .catch(() => {}),
        150
      );
    };
    let staleTimer: ReturnType<typeof setTimeout> | undefined;
    const stale = new Map<string, unknown[]>();
    // Opening a room can bring many state events at once, and every refetch loads the whole state
    const refetchStale = () => {
      staleTimer = undefined;
      for (const queryKey of stale.values()) void queryClient.invalidateQueries({ queryKey });
      stale.clear();
    };
    let syncState: SyncState | null = null;
    let restartTimer: ReturnType<typeof setTimeout> | undefined;
    const restartSync = () => {
      if (syncState && STOPPED_STATES.has(syncState)) void client.startSync().catch(() => {});
    };
    const onSyncState = (state: SyncState) => {
      syncState = state;
      setSyncState(state);
      clearTimeout(restartTimer);
      if (STOPPED_STATES.has(state)) restartTimer = setTimeout(restartSync, SYNC_RESTART_DELAY_MS);
    };
    window.addEventListener('online', restartSync);
    let loaded = false;
    let roomsReceived = false;
    const subscriptions = [
      client.watchSyncState(onSyncState),
      client.watchLoadState((state) => {
        if (state === 'loading') return;
        loaded = true;
        if (roomsReceived) setReady(true);
      }),
      client.watchSpaces((diffs) => {
        setSpaces((spaces) => applyDiffs(spaces, diffs));
        refreshGraph();
      }),
      client.watchRooms(5000, (diffs) => {
        setRooms((rooms) => applyDiffs(rooms, diffs));
        roomsReceived = true;
        if (loaded) setReady(true);
        refreshGraph();
      }),
      client.watchRoomSections(setSections),
      client.watchRoomSectionOrder(setSectionOrder),
      client.watchRecentEmoji(setRecentEmoji),
      client.watchGifFavourites(setGifFavourites),
      client.watchRoomAccountData('m.tag', (pairs) =>
        setTagNames(
          new Map(
            pairs.map(([roomId, content]) => [
              roomId,
              Object.keys((content as { tags?: Record<string, unknown> } | null)?.tags ?? {}),
            ])
          )
        )
      ),
      client.watchStateChanges(({ roomId, eventType }) => {
        if (eventType === 'm.space.child' || eventType === 'm.space.parent') refreshGraph();
        for (const queryKey of staleQueries(roomId, eventType))
          stale.set(queryKey.join(), queryKey);
        staleTimer ??= setTimeout(refetchStale, STALE_QUERIES_DELAY_MS);
        if (/^(im\.ponies\.room_emotes|m\.room\.image_pack|m\.space\.parent)$/.test(eventType))
          invalidateImagePacks();
        window.dispatchEvent(
          new CustomEvent('wizardchat:state', { detail: { roomId, eventType } })
        );
      }),
    ];
    return () => {
      clearTimeout(graphTimer);
      clearTimeout(staleTimer);
      clearTimeout(restartTimer);
      window.removeEventListener('online', restartSync);
      subscriptions.forEach((s) => s.cancel());
      setRecentEmoji([]);
      setGifFavourites([]);
    };
  }, [
    client,
    setRooms,
    setSpaces,
    setGraph,
    setSyncState,
    setReady,
    setSections,
    setSectionOrder,
    setTagNames,
    setRecentEmoji,
    setGifFavourites,
    queryClient,
  ]);

  return null;
}

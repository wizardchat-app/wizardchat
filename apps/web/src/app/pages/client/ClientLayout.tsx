import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ThemeEditorPanel } from '@/app/features/themeEditor/ThemeEditorPanel';
import { Routes, Route, Navigate, useParams, useLocation, useNavigate } from 'react-router-dom';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import {
  currentSpaceIdAtom,
  currentRoomIdAtom,
  sidebarViewAtom,
  globalSearchOpenAtom,
  createSpaceOpenAtom,
  inboxOpenAtom,
  membersPanelOpenAtom,
  spaceMembersPanelOpenAtom,
  widgetsPanelOpenAtom,
  mediaPanelOpenAtom,
  pendingEventJumpAtom,
  threadsPanelViewAtom,
  themeEditorAtom,
  threadPanelExpandedAtom,
  activeNowOpenAtom,
  closeCoveringPanelAtom,
  dockCoveringPanelAtom,
  sidePanelsCoverAtom,
  roomChatPanelOpenAtom,
  roomChatRoomIdAtom,
  closeRoomChatAtom,
  enterRoomSidePanelAtom,
  openRoomChatAtom,
  isInCallAtom,
  callActionsAtom,
  callRoomIdAtom,
  callEffectiveViewAtom,
  settingsOpenAtom,
  settingsPageAtom,
} from '@/app/store/atoms';
import { commandActionsAtom } from '@/app/store/atoms/call';
import type { SidebarView } from '@/app/store/atoms';
import { mergeHomeAndDmsAtom } from '@/app/store/atoms/settings';
import { useSyncReady } from '@/app/hooks/useSync';
import { useMatrixToLinks } from '@/app/hooks/useMatrixToLinks';
import { useSettingsSync } from '@/app/hooks/useSettingsSync';
import { useVerification } from '@/app/hooks/useVerification';
import {
  isEditableTarget,
  isModOnly,
  shortcutKey,
} from '@/app/features/keyboardShortcuts/keyEvents';
import { useGlobalKeysPermissionWatch, useVoiceKeybinds } from '@/app/hooks/useKeybinds';
import { IS_MAC } from '@/app/util/platform';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import { roomsByIdAtom, useRoom, useSpaceGraph } from '@/app/data';
import { isChildOfSpace, findParentSpaceId, isForumRoom, isVoiceRoom } from '@/util/matrix';
import { Timeline } from '@/app/features/timeline';
import { TitleBar, TitleBarSearch } from '@/app/components/TitleBar';
import { Inbox } from '@/app/features/inbox';
import { useMediaQuery } from '@/app/hooks/useMediaQuery';
import { useLongPressContextMenu } from '@/app/hooks/useLongPressContextMenu';
import { TOUCH_FIRST_QUERY } from '@/theme/uiDensity';
import { CallLayer } from '@/app/features/calls/CallLayer';
import { useJoinVoiceRoom } from '@/app/features/calls/useJoinVoiceRoom';
import { CallContainerProvider, CallContainer } from '@/app/features/calls/CallContainer';
import { CallController } from '@/app/features/calls/CallController';
import { WatchTogetherController } from '@/app/features/calls/watchTogether/WatchTogetherController';
import { useTranslation } from 'react-i18next';
import { useClientNotifications } from './hooks/useClientNotifications';
import { useRecordLastRoom, useSwitchContext } from './hooks/useContextNavigation';
import { useFollowSpaceUpgrades } from './hooks/useFollowSpaceUpgrades';
import { useFaviconBadge } from '@/app/hooks/useFaviconBadge';
import { DesktopTray } from '@/app/hooks/DesktopTray';
import { useDocumentTitle } from '@/app/hooks/useDocumentTitle';
import { registerNotificationServiceWorker } from '@/app/hooks/useNotifications';
import { useUpdateCheck } from '@/app/hooks/useUpdateCheck';
import { usePresenceSender } from '@/app/hooks/usePresenceSender';
import { useBindFavouriteRooms } from '@/app/hooks/useBindFavouriteRooms';
import { usePresenceListener } from '@/app/hooks/usePresenceListener';
import { useConnectionStatusWatcher } from '@/app/hooks/useConnectionStatus';
import { useCustomStatusSync } from '@/app/features/status/customStatus';
import { UpdateButton } from '@/app/components/UpdateButton/UpdateButton';
import { EncryptionWarningButton } from '@/app/components/EncryptionWarningButton/EncryptionWarningButton';
import { HelpButton } from '@/app/components/HelpButton/HelpButton';
import { SpacesList } from './SpacesList';
import { RoomListPanel } from './RoomListPanel';
import { MembersSidebar } from './MembersSidebar';
import * as sidebarCss from './MembersSidebar.css';
import * as threadPanelCss from './ThreadPanel.css';
import * as sidePanelCss from './SidePanel.css';
import { ThreadPanel } from './ThreadPanel';
import { ForumRoom } from './ForumRoom';
import { ThreadListPanel } from './ThreadListPanel';
import { MediaPanel } from './MediaPanel';
import { VoiceRoomChatPanel } from './VoiceRoomChatPanel';
import { WidgetsPanel } from '@/app/features/widget/WidgetsPanel';
import { VoiceRoomStage } from '@/app/features/calls/VoiceRoomStage';
import { GlobalModals } from './GlobalModals';
import { SpaceOverview } from './SpaceOverview';
import { ActiveNowPanel } from './ActiveNowPanel';
import { HomeOverview } from '@/app/features/home';
import { RoomPreviewPage, useRoomRoutePreview } from '@/app/features/roomPreview';
import * as css from './ClientLayout.css';

function HomePage() {
  const client = getMatrixClientOrNull();
  const activeNowOpen = useAtomValue(activeNowOpenAtom);
  const panelsCover = useAtomValue(sidePanelsCoverAtom);
  if (!client) return null;
  return (
    <div className={css.homeLayout}>
      <div className={activeNowOpen && panelsCover ? css.mainContentHidden : css.homeMain}>
        <HomeOverview client={client} />
      </div>
      {activeNowOpen && <ActiveNowPanel client={client} />}
    </div>
  );
}

const RoomPage = memo(function RoomPage() {
  const { roomId } = useParams<{ roomId: string }>();
  const client = getMatrixClientOrNull();
  const room = useRoom(roomId ? decodeURIComponent(roomId) : null);
  const syncReady = useSyncReady();
  const preview = useRoomRoutePreview(roomId ? decodeURIComponent(roomId) : null, syncReady);
  if (!client || !roomId) return null;
  const decodedRoomId = decodeURIComponent(roomId);
  if (preview === 'show') return <RoomPreviewPage key={decodedRoomId} roomId={decodedRoomId} />;
  if (preview === 'pending' || room?.isInvite) return null;
  if (room && isVoiceRoom(room)) {
    return <VoiceRoomStage key={decodedRoomId} client={client} roomId={decodedRoomId} />;
  }
  if (isForumRoom(room)) {
    return <ForumRoom key={decodedRoomId} client={client} roomId={decodedRoomId} />;
  }
  return <Timeline key={decodedRoomId} client={client} roomId={decodedRoomId} />;
});

function SpaceOverviewPage() {
  const { spaceId } = useParams<{ spaceId: string }>();
  if (!spaceId) return null;
  const decodedSpaceId = decodeURIComponent(spaceId);
  return <SpaceOverview spaceId={decodedSpaceId} />;
}

export function ClientLayout() {
  const { t } = useTranslation();
  const client = getMatrixClientOrNull();
  const [currentSpaceId, setCurrentSpaceId] = useAtom(currentSpaceIdAtom);
  const [sidebarView, setSidebarView] = useAtom(sidebarViewAtom);

  const currentSpaceIdRef = useRef(currentSpaceId);
  currentSpaceIdRef.current = currentSpaceId;
  const spaceGraph = useSpaceGraph();
  const spaceGraphRef = useRef(spaceGraph);
  spaceGraphRef.current = spaceGraph;
  const roomsById = useAtomValue(roomsByIdAtom);

  const switchContext = useSwitchContext();
  const handleSelectView = useCallback(
    (view: SidebarView, spaceId?: string | null) => {
      const nextSpaceId = spaceId ?? null;
      if (view === sidebarView && (view !== 'space' || nextSpaceId === currentSpaceId)) return;
      switchContext(view, nextSpaceId);
    },
    [sidebarView, currentSpaceId, switchContext]
  );

  const location = useLocation();
  useRecordLastRoom();
  useFollowSpaceUpgrades();

  useDocumentTitle();
  const spaceOverviewMatch = location.pathname.match(/^\/space\/(.+)/);
  const spaceOverviewSpaceId = spaceOverviewMatch
    ? decodeURIComponent(spaceOverviewMatch[1])
    : null;
  const roomMatch = location.pathname.match(/^\/(?:r|dm)\/(.+)/);
  const currentRoomId = roomMatch ? decodeURIComponent(roomMatch[1]) : null;
  const sidebarRoomId = spaceOverviewSpaceId ?? currentRoomId;

  const [selectedRoomId, setCurrentRoomId] = useAtom(currentRoomIdAtom);

  // Extract stable values from mutable location.state
  const navState = location.state as
    { sidebarView?: SidebarView; currentSpaceId?: string | null } | null | undefined;
  const stateSidebar = navState?.sidebarView;
  const stateSpaceId = navState?.currentSpaceId;

  // Sync sidebar/space/room atoms with the current URL
  useLayoutEffect(() => {
    const path = location.pathname;

    const dmMatch = path.match(/^\/dm\/(.+)/);
    if (dmMatch) {
      const roomId = decodeURIComponent(dmMatch[1]);
      setSidebarView(stateSidebar ?? 'dms');
      setCurrentSpaceId(stateSpaceId !== undefined ? stateSpaceId : null);
      setCurrentRoomId(roomId);
      return;
    }

    const spaceMatch = path.match(/^\/space\/(.+)/);
    if (spaceMatch) {
      const spaceId = decodeURIComponent(spaceMatch[1]);
      setSidebarView(stateSidebar ?? 'space');
      setCurrentSpaceId(stateSpaceId ?? spaceId);
      setCurrentRoomId(null);
      return;
    }

    const roomMatch = path.match(/^\/r\/(.+)/);
    if (roomMatch) {
      const roomId = decodeURIComponent(roomMatch[1]);
      setCurrentRoomId(roomId);

      if (stateSidebar !== undefined || stateSpaceId !== undefined) {
        if (stateSidebar !== undefined) setSidebarView(stateSidebar);
        if (stateSpaceId !== undefined) setCurrentSpaceId(stateSpaceId);
        return;
      }

      const graph = spaceGraphRef.current;
      const keepSpaceId = !client
        ? null
        : currentSpaceIdRef.current && isChildOfSpace(roomId, currentSpaceIdRef.current, graph)
          ? currentSpaceIdRef.current
          : findParentSpaceId(roomId, graph);
      setSidebarView(keepSpaceId ? 'space' : 'home');
      setCurrentSpaceId(keepSpaceId);
      return;
    }

    if (path === '/') {
      setSidebarView(stateSidebar ?? 'home');
      setCurrentSpaceId(stateSpaceId !== undefined ? stateSpaceId : null);
      setCurrentRoomId(null);
    }
  }, [
    location.pathname,
    stateSidebar,
    stateSpaceId,
    client,
    setSidebarView,
    setCurrentSpaceId,
    setCurrentRoomId,
  ]);

  const mergeHomeAndDms = useAtomValue(mergeHomeAndDmsAtom);
  useLayoutEffect(() => {
    if (mergeHomeAndDms && sidebarView === 'dms') setSidebarView('home');
  }, [mergeHomeAndDms, sidebarView, setSidebarView]);

  const openGlobalSearch = useSetAtom(globalSearchOpenAtom);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && shortcutKey(e) === 'k') {
        e.preventDefault();
        openGlobalSearch(true);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [openGlobalSearch]);

  const navigate = useNavigate();
  useEffect(() => {
    const keyStep = (e: KeyboardEvent): -1 | 1 | null => {
      if (e.shiftKey) return null;
      if (IS_MAC && isModOnly(e) && !e.altKey) {
        if (e.code === 'BracketLeft') return -1;
        if (e.code === 'BracketRight') return 1;
        return null;
      }
      if (!e.altKey || e.ctrlKey || e.metaKey) return null;
      if (IS_MAC && isEditableTarget(e)) return null;
      if (e.key === 'ArrowLeft') return -1;
      if (e.key === 'ArrowRight') return 1;
      return null;
    };
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const step = keyStep(e);
      if (!step) return;
      e.preventDefault();
      const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
      if (step === -1 && idx <= 0) return;
      navigate(step);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [navigate]);

  // Keyboard shortcuts settings
  const openSettings = useSetAtom(settingsOpenAtom);
  const setSettingsPage = useSetAtom(settingsPageAtom);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && shortcutKey(e) === '/') {
        e.preventDefault();
        setSettingsPage('keybinds');
        openSettings(true);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [openSettings, setSettingsPage]);

  const setInboxOpen = useSetAtom(inboxOpenAtom);
  const setCreateSpaceOpen = useSetAtom(createSpaceOpenAtom);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !isModOnly(e) || e.altKey) return;
      const key = shortcutKey(e);
      if (key === 'i' && !e.shiftKey && !isEditableTarget(e)) {
        e.preventDefault();
        setInboxOpen((open) => !open);
      } else if (key === 'n' && e.shiftKey) {
        e.preventDefault();
        setCreateSpaceOpen({ open: true });
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [setInboxOpen, setCreateSpaceOpen]);

  useSettingsSync(client);
  useMatrixToLinks(client);

  useVerification(client);

  const callActions = useAtomValue(callActionsAtom);
  const isInCall = useAtomValue(isInCallAtom);
  const startCall = callActions?.start;
  const hangupCall = callActions?.hangup;
  const callToggleMute = callActions?.toggleMute;
  const callToggleDeafen = callActions?.toggleDeafen;
  const callToggleScreenShare = callActions?.toggleScreenshare;
  const callToggleCamera = callActions?.toggleVideo;

  const placeCall = useCallback(
    async (roomId: string) => {
      if (!client || !startCall) return;
      if (!roomsById.has(roomId)) return;
      await startCall(roomId, { voiceOnly: true, presentation: 'room', ring: true });
    },
    [client, startCall, roomsById]
  );

  const joinVoiceRoom = useJoinVoiceRoom(client);

  const setCommandActions = useSetAtom(commandActionsAtom);
  useEffect(() => {
    setCommandActions({
      placeCall,
      joinVoice: joinVoiceRoom,
      hangup: hangupCall,
    });
    return () => setCommandActions(null);
  }, [placeCall, joinVoiceRoom, hangupCall, setCommandActions]);

  const enterRoomSidePanel = useSetAtom(enterRoomSidePanelAtom);
  const inVoiceRoom = isVoiceRoom(selectedRoomId ? roomsById.get(selectedRoomId) : null);
  useLayoutEffect(() => {
    enterRoomSidePanel({ context: inVoiceRoom ? 'voice' : 'room', roomId: selectedRoomId });
  }, [inVoiceRoom, selectedRoomId, enterRoomSidePanel]);

  const panelsCover = useAtomValue(sidePanelsCoverAtom);
  const dockCoveringPanel = useSetAtom(dockCoveringPanelAtom);
  useLayoutEffect(() => {
    if (!panelsCover) dockCoveringPanel();
  }, [panelsCover, dockCoveringPanel]);

  const closeCoveringPanel = useSetAtom(closeCoveringPanelAtom);
  const overviewPath = currentRoomId ? null : location.pathname;
  useLayoutEffect(() => {
    if (overviewPath) closeCoveringPanel();
  }, [overviewPath, closeCoveringPanel]);

  // Keyboard shortcuts
  const [membersPanelOpen, setMembersPanelOpen] = useAtom(membersPanelOpenAtom);
  const [spaceMembersPanelOpen, setSpaceMembersPanelOpen] = useAtom(spaceMembersPanelOpenAtom);
  // The room members panel is hidden on a space overview
  const membersPanelVisible = spaceOverviewSpaceId ? spaceMembersPanelOpen : membersPanelOpen;
  const setMembersVisible = spaceOverviewSpaceId ? setSpaceMembersPanelOpen : setMembersPanelOpen;
  const [threadsPanelView, setThreadsPanelView] = useAtom(threadsPanelViewAtom);
  const [widgetsPanelOpen, setWidgetsPanelOpen] = useAtom(widgetsPanelOpenAtom);
  const [mediaPanelOpen, setMediaPanelOpen] = useAtom(mediaPanelOpenAtom);
  const currentRoom = currentRoomId ? roomsById.get(currentRoomId) : null;
  const themeEditorOpen = useAtomValue(themeEditorAtom) !== null;
  const threadPanelExpanded = useAtomValue(threadPanelExpandedAtom);

  const [threadsClosing, setThreadsClosing] = useState(false);
  const closeThreadsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelThreadsClose = useCallback(() => {
    if (closeThreadsTimer.current !== null) {
      clearTimeout(closeThreadsTimer.current);
      closeThreadsTimer.current = null;
    }
    setThreadsClosing(false);
  }, []);

  const closeThreads = useCallback(() => {
    if (!threadsPanelView) return;
    setThreadsClosing(true);
    if (closeThreadsTimer.current !== null) clearTimeout(closeThreadsTimer.current);
    closeThreadsTimer.current = setTimeout(() => {
      setThreadsPanelView(null);
      setThreadsClosing(false);
      closeThreadsTimer.current = null;
    }, 220);
  }, [threadsPanelView, setThreadsPanelView]);

  useEffect(() => () => cancelThreadsClose(), [cancelThreadsClose]);

  // A fresh open request cancels an in-flight closing animation
  useEffect(() => {
    if (threadsPanelView) cancelThreadsClose();
  }, [threadsPanelView, cancelThreadsClose]);

  // Voice-room chat panel (opened via the room list's "Open chat" action)
  const roomChatOpen = useAtomValue(roomChatPanelOpenAtom);
  const roomChatRoomId = useAtomValue(roomChatRoomIdAtom);
  const closeRoomChat = useSetAtom(closeRoomChatAtom);
  const openRoomChat = useSetAtom(openRoomChatAtom);
  const callRoomId = useAtomValue(callRoomIdAtom);
  const callView = useAtomValue(callEffectiveViewAtom);
  const setPendingJump = useSetAtom(pendingEventJumpAtom);
  const jumpToRoomEvent = useCallback(
    (eventId: string) => {
      if (!currentRoomId) return;
      setPendingJump({ roomId: currentRoomId, eventId });
      const callCoversChat = callRoomId === currentRoomId && callView === 'fullscreen';
      if (inVoiceRoom || callCoversChat) openRoomChat(currentRoomId);
    },
    [currentRoomId, setPendingJump, callRoomId, callView, inVoiceRoom, openRoomChat]
  );
  // In a voice room, media and threads are opened from the chat panel and take its place
  const backToRoomChat =
    inVoiceRoom && currentRoomId
      ? () => {
          setMediaPanelOpen(false);
          setThreadsPanelView(null);
          openRoomChat(currentRoomId);
        }
      : undefined;
  const [roomChatClosing, setRoomChatClosing] = useState(false);
  const roomChatCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelRoomChatClose = useCallback(() => {
    if (roomChatCloseTimer.current !== null) {
      clearTimeout(roomChatCloseTimer.current);
      roomChatCloseTimer.current = null;
    }
    setRoomChatClosing(false);
  }, []);

  const closeRoomChatPanel = useCallback(() => {
    if (!roomChatOpen) return;
    setRoomChatClosing(true);
    if (roomChatCloseTimer.current !== null) clearTimeout(roomChatCloseTimer.current);
    roomChatCloseTimer.current = setTimeout(() => {
      closeRoomChat();
      setRoomChatClosing(false);
      roomChatCloseTimer.current = null;
    }, 220);
  }, [roomChatOpen, closeRoomChat]);

  useEffect(() => () => cancelRoomChatClose(), [cancelRoomChatClose]);

  useEffect(() => {
    if (roomChatOpen) cancelRoomChatClose();
  }, [roomChatOpen, cancelRoomChatClose]);

  useEffect(() => {
    if (!roomChatOpen || !roomChatRoomId) return;
    // The atom, not the URL: the router applies navigations in a transition, so the URL can
    // still show the previous room for a render after the chat was opened for the new one
    const room = selectedRoomId ? roomsById.get(selectedRoomId) : null;
    const sameRoom = !!room && room.id === roomChatRoomId;
    // Voice rooms have no timeline, so the panel is always the chat surface there.
    const voiceRoomChat = !!room && isVoiceRoom(room);
    // Normal rooms keep their own timeline visible except while a fullscreen call covers it.
    const callCoversTimeline = callRoomId === roomChatRoomId && callView === 'fullscreen';
    // Moving between voice rooms keeps the chat open, now for the new room
    if (room && voiceRoomChat && !sameRoom) openRoomChat(room.id);
    else if (!sameRoom || (!voiceRoomChat && !callCoversTimeline)) closeRoomChatPanel();
  }, [
    roomChatOpen,
    roomChatRoomId,
    selectedRoomId,
    roomsById,
    callRoomId,
    callView,
    closeRoomChatPanel,
    openRoomChat,
  ]);

  useEffect(() => {
    cancelThreadsClose();
  }, [currentRoomId, cancelThreadsClose]);

  useEffect(() => {
    if (membersPanelOpen) cancelThreadsClose();
  }, [membersPanelOpen, cancelThreadsClose]);

  useEffect(() => {
    if (spaceOverviewSpaceId) setSpaceMembersPanelOpen(false);
  }, [spaceOverviewSpaceId, setSpaceMembersPanelOpen]);

  const sidePanelShown =
    (membersPanelVisible && !!sidebarRoomId) ||
    (widgetsPanelOpen && !spaceOverviewSpaceId && !!currentRoomId) ||
    (mediaPanelOpen && !!currentRoom && !currentRoom.isInvite) ||
    (!!threadsPanelView && !!currentRoomId) ||
    roomChatOpen;
  const mainCovered =
    (panelsCover && sidePanelShown) || (!!threadsPanelView && threadPanelExpanded);

  useGlobalKeysPermissionWatch();
  useVoiceKeybinds(isInCall, {
    toggleMute: callToggleMute ?? (() => {}),
    toggleDeafen: callToggleDeafen ?? (() => {}),
    toggleScreenShare: callToggleScreenShare ?? (() => {}),
    toggleCamera: callToggleCamera ?? (() => {}),
  });

  useClientNotifications();

  useEffect(() => {
    registerNotificationServiceWorker();
  }, []);

  useFaviconBadge();
  useUpdateCheck();

  usePresenceSender(client);
  useBindFavouriteRooms();
  usePresenceListener(client);
  useConnectionStatusWatcher();
  useCustomStatusSync(client);

  const touchFirst = useMediaQuery(TOUCH_FIRST_QUERY);
  useLongPressContextMenu(touchFirst);

  return (
    <>
      <CallContainerProvider>
        <div className={css.appFrame}>
          <TitleBar
            center={<TitleBarSearch />}
            end={
              <>
                <UpdateButton />
                <EncryptionWarningButton />
                <Inbox />
                <HelpButton />
              </>
            }
          />
          <div className={css.appShell}>
            {/* Sidebar: spaces column + room list panel */}
            <nav aria-label={t('nav.title')} className={css.sidebar}>
              <SpacesList
                sidebarView={sidebarView}
                currentSpaceId={currentSpaceId}
                onSelectView={handleSelectView}
              />
              <RoomListPanel onVoiceJoin={joinVoiceRoom} />
            </nav>

            {/* Main content - call layer above the chat timeline */}
            <main className={`${css.mainContent}${mainCovered ? ` ${css.mainContentHidden}` : ''}`}>
              <CallContainer />
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/space/:spaceId" element={<SpaceOverviewPage />} />
                <Route path="/r/:roomId" element={<RoomPage />} />
                <Route path="/dm/:roomId" element={<RoomPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
              <CallLayer client={client} />
              <CallController />
              <WatchTogetherController />
              {window.desktopAPI?.setTrayState && <DesktopTray />}
            </main>

            <MembersSidebar
              spaceId={sidebarRoomId}
              open={membersPanelVisible}
              onClose={() => setMembersVisible(false)}
              className={
                membersPanelVisible
                  ? sidebarCss.membersSidebarOpen
                  : sidebarCss.membersSidebarClosed
              }
            />

            {widgetsPanelOpen && !spaceOverviewSpaceId && currentRoomId && client && (
              <WidgetsPanel
                key={currentRoomId}
                client={client}
                roomId={currentRoomId}
                className={sidePanelCss.sidePanelOpen}
                onClose={() => setWidgetsPanelOpen(false)}
              />
            )}

            {mediaPanelOpen && currentRoom && !currentRoom.isInvite && client && (
              <MediaPanel
                key={currentRoom.id}
                client={client}
                roomId={currentRoom.id}
                className={sidePanelCss.sidePanelOpen}
                onJumpToEvent={jumpToRoomEvent}
                onBack={backToRoomChat}
                onClose={() => setMediaPanelOpen(false)}
              />
            )}

            {threadsPanelView && currentRoomId && client && (
              <>
                {threadsPanelView.type === 'list' ? (
                  <ThreadListPanel
                    key={currentRoomId}
                    client={client}
                    roomId={currentRoomId}
                    className={threadsClosing ? undefined : sidePanelCss.sidePanelOpen}
                    onSelectThread={(rootEventId) =>
                      setThreadsPanelView({ type: 'thread', rootEventId })
                    }
                    onBack={backToRoomChat}
                    onClose={closeThreads}
                  />
                ) : (
                  <ThreadPanel
                    client={client}
                    roomId={currentRoomId}
                    rootEventId={threadsPanelView.rootEventId}
                    className={threadsClosing ? undefined : threadPanelCss.threadPanelOpen}
                    onJumpToRoomEvent={jumpToRoomEvent}
                    onClose={closeThreads}
                    onBack={() => setThreadsPanelView({ type: 'list' })}
                  />
                )}
              </>
            )}

            {themeEditorOpen && <ThemeEditorPanel />}

            {roomChatOpen && roomChatRoomId && client && (
              <>
                <VoiceRoomChatPanel
                  client={client}
                  roomId={roomChatRoomId}
                  className={roomChatClosing ? undefined : sidePanelCss.sidePanelOpen}
                  onClose={closeRoomChatPanel}
                />
              </>
            )}
          </div>
        </div>
      </CallContainerProvider>

      <GlobalModals />
    </>
  );
}

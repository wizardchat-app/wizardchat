import { useCallback } from 'react';
import { useAtom, useAtomValue } from 'jotai';
import { useNavigate } from 'react-router-dom';
import { callActionsAtom, callSessionAtom, callUiAtom } from '@/app/store/atoms/call';
import { currentRoomIdAtom, currentSpaceIdAtom } from '@/app/store/atoms/rooms';
import { sidebarViewAtom } from '@/app/store/atoms/ui';
import { roomsByIdAtom } from '@/app/data';
import { isDmRoom } from '@/util/matrix';

export function useReturnToCall(): () => void {
  const ui = useAtomValue(callUiAtom);
  const actions = useAtomValue(callActionsAtom);
  const session = useAtomValue(callSessionAtom);
  const currentRoomId = useAtomValue(currentRoomIdAtom);
  const [currentSpaceId] = useAtom(currentSpaceIdAtom);
  const [sidebarView] = useAtom(sidebarViewAtom);
  const navigate = useNavigate();
  const roomsById = useAtomValue(roomsByIdAtom);

  return useCallback(() => {
    const roomId = ui.roomId;
    if (!roomId) return;
    if (session?.inBrowser) {
      session.showWindow?.();
      return;
    }
    if (currentRoomId !== roomId) {
      const room = roomsById.get(roomId);
      const path = isDmRoom(room)
        ? `/dm/${encodeURIComponent(roomId)}`
        : `/r/${encodeURIComponent(roomId)}`;
      navigate(path, { state: { sidebarView, currentSpaceId } });
    }
    actions?.setPresentation('room');
  }, [
    ui.roomId,
    session,
    currentRoomId,
    roomsById,
    navigate,
    sidebarView,
    currentSpaceId,
    actions,
  ]);
}

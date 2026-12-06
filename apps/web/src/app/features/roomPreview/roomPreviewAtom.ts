import { atom, useSetAtom } from 'jotai';
import type { PublicRoom } from '@wizardchat/core';

export interface RoomPreviewRequest {
  idOrAlias: string;
  via?: string[];
  initial?: PublicRoom;
}

export const roomPreviewAtom = atom<RoomPreviewRequest | null>(null);

export function useOpenRoomPreview(): (request: RoomPreviewRequest) => void {
  return useSetAtom(roomPreviewAtom);
}

export function roomPath(roomId: string, isSpace: boolean, isDirect: boolean): string {
  const id = encodeURIComponent(roomId);
  if (isSpace) return `/space/${id}`;
  return isDirect ? `/dm/${id}` : `/r/${id}`;
}

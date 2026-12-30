import { memo, useCallback } from 'react';
import { useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import { presenceMapAtom, presenceVisibleAtom } from '@/app/store/atoms';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import { showLastMessageAtom, showRoomAvatarsAtom } from '@/app/store/atoms/settings';
import { lastMessagePreview } from '@/util/lastMessage';
import { useContextMenu } from '@/app/hooks/useContextMenu';
import { useRoomMenu } from './hooks/useRoomMenu';
import { useRoomNotifLevel } from '@/app/hooks/useRoomNotifLevel';
import { ChatListItem } from './ChatListItem';
import type { RoomEntry } from '@/app/features/room/useRooms';
import type { DmEntry } from '@/app/hooks/useDms';

interface RoomListItemProps {
  entry: RoomEntry;
  isActive: boolean;
  hasActiveCall?: boolean;
  isInCall?: boolean;
  voiceMembers?: string[];
  compactVoice?: boolean;
  onSelect: (roomId: string) => void;
  onOpenChat: (roomId: string) => void;
  onOpenChatOnly?: (roomId: string) => void;
}

export const RoomListItem = memo(function RoomListItem({
  entry,
  isActive,
  hasActiveCall,
  isInCall,
  voiceMembers,
  compactVoice,
  onSelect,
  onOpenChat,
  onOpenChatOnly,
}: RoomListItemProps) {
  const { t } = useTranslation();
  const { openContextMenu } = useContextMenu();
  const showRoomAvatars = useAtomValue(showRoomAvatarsAtom);
  const showLastMessage = useAtomValue(showLastMessageAtom);
  const { level } = useRoomNotifLevel(entry.roomId);
  const buildMenu = useRoomMenu(entry.roomId, {
    name: entry.name,
    isDm: false,
    organize: true,
    onOpenChat: entry.hasVoiceRoom ? () => onOpenChatOnly?.(entry.roomId) : undefined,
  });

  const handleClick = useCallback(() => {
    onSelect(entry.roomId);
  }, [onSelect, entry.roomId]);

  const handleDoubleClick = useCallback(() => {
    onOpenChat(entry.roomId);
  }, [onOpenChat, entry.roomId]);

  const handleContextMenu = (e: React.MouseEvent) => openContextMenu(e, buildMenu());

  return (
    <ChatListItem
      name={entry.name}
      formerName={entry.room.isEmpty}
      roomId={entry.roomId}
      avatarMxc={entry.avatarMxc}
      isActive={isActive}
      unread={entry.unread}
      hasVoiceRoom={entry.hasVoiceRoom}
      isForum={entry.room.isForum}
      hasActiveCall={hasActiveCall}
      isInCall={isInCall}
      voiceMembers={voiceMembers}
      compactVoice={compactVoice}
      isMuted={level === 'mute'}
      showTypeBadge={true}
      hideAvatar={!showRoomAvatars}
      preview={
        showLastMessage && !entry.hasVoiceRoom
          ? lastMessagePreview(entry.room, getMatrixClientOrNull()?.userId(), t)
          : null
      }
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      onContextMenu={handleContextMenu}
      onMenuClick={handleContextMenu}
    />
  );
});

interface DmListItemProps {
  entry: DmEntry;
  isActive: boolean;
  hasActiveCall?: boolean;
  isInCall?: boolean;
  organize?: boolean;
  onSelect: (roomId: string, isDm: boolean) => void;
}

export const DmListItem = memo(function DmListItem({
  entry,
  isActive,
  hasActiveCall,
  isInCall,
  organize,
  onSelect,
}: DmListItemProps) {
  const { t } = useTranslation();
  const { openContextMenu } = useContextMenu();
  const { level } = useRoomNotifLevel(entry.roomId);
  const client = getMatrixClientOrNull();
  const presenceVisible = useAtomValue(presenceVisibleAtom);
  const partnerPresence = useAtomValue(presenceMapAtom)[entry.partnerId];
  const showLastMessage = useAtomValue(showLastMessageAtom);
  const buildMenu = useRoomMenu(entry.roomId, {
    name: entry.name,
    isDm: true,
    organize: !!organize,
  });

  const handleClick = useCallback(() => {
    onSelect(entry.roomId, true);
  }, [onSelect, entry.roomId]);

  const handleContextMenu = (e: React.MouseEvent) => openContextMenu(e, buildMenu());

  return (
    <ChatListItem
      name={entry.name}
      formerName={entry.room.isEmpty}
      roomId={entry.roomId}
      avatarMxc={entry.avatarMxc}
      avatarPlaceholder={entry.room.hasOwnName ? 'initial' : 'logo'}
      avatarId={entry.room.hasOwnName ? entry.roomId : entry.partnerId}
      isActive={isActive}
      unread={entry.unread}
      hasActiveCall={hasActiveCall}
      isInCall={isInCall}
      isMuted={level === 'mute'}
      preview={showLastMessage ? lastMessagePreview(entry.room, client?.userId(), t) : null}
      presence={presenceVisible ? partnerPresence : undefined}
      onClick={handleClick}
      onContextMenu={handleContextMenu}
      onMenuClick={handleContextMenu}
    />
  );
});

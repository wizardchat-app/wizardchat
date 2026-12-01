import type { RoomSummary } from '@wizardchat/core';

export interface UnreadState {
  mentions: number;
  unread: boolean;
}

export const NO_UNREAD: UnreadState = { mentions: 0, unread: false };

export function roomUnreadState(room: RoomSummary): UnreadState {
  return {
    mentions: room.unreadMentions,
    unread: room.unreadMentions > 0 || room.unreadMessages > 0 || room.markedUnread,
  };
}

export function sumUnread(states: Iterable<UnreadState>): UnreadState {
  let mentions = 0;
  let unread = false;
  for (const state of states) {
    mentions += state.mentions;
    unread ||= state.unread;
  }
  return { mentions, unread };
}

export function roomIsUnread(room: RoomSummary): boolean {
  return roomUnreadState(room).unread;
}

export function roomCanMarkRead(room: RoomSummary): boolean {
  return roomIsUnread(room) || room.unreadThreads > 0;
}

export function roomHasUnreadMention(room: RoomSummary): boolean {
  return room.unreadMentions > 0;
}

import { useMemo } from 'react';
import { useAllJoinedSpaces, useAllRooms } from '@/app/data';
import { dmName } from '@/app/hooks/useDms';
import { roomUnreadState } from '@/util/mentions';
import * as css from './RoomSwitcher.css';

export type RoomKind = 'room' | 'dm' | 'space';

export type RoomEntry = {
  roomId: string;
  avatarId: string;
  name: string;
  /** The other person in a DM, who can be searched for when the DM has its own name */
  partnerName: string | null;
  /** Without a picture, drawn like a person */
  showsPerson: boolean;
  kind: RoomKind;
  isVoice: boolean;
  isForum: boolean;
  canSendMessages: boolean;
  avatarMxc: string | null;
  mentions: number;
  unread: boolean;
  lastActiveTs: number;
};

export function entryMatches(entry: RoomEntry, text: string): boolean {
  return [entry.name, entry.partnerName].some((name) => name?.toLowerCase().includes(text));
}

export function useRoomEntries(): RoomEntry[] {
  const rooms = useAllRooms();
  const spaces = useAllJoinedSpaces();

  return useMemo(() => {
    const entries: RoomEntry[] = [];
    for (const room of rooms) {
      if (room.isInvite || room.isSpace || room.isTombstoned) continue;
      const dm = room.isDirect;
      const partnerId = dm ? room.dmUserId : null;
      const showsPerson = dm && !room.hasOwnName;
      const name = dm ? dmName(room) : room.name || '(unknown)';
      entries.push({
        roomId: room.id,
        avatarId: showsPerson && partnerId ? partnerId : room.id,
        name,
        showsPerson,
        partnerName: dm ? room.dmUserName : null,
        kind: dm ? 'dm' : 'room',
        isVoice: room.isVoice,
        isForum: room.isForum,
        canSendMessages: room.canSendMessages,
        avatarMxc: room.avatarUrl,
        ...roomUnreadState(room),
        lastActiveTs: room.lastActivity ?? 0,
      });
    }
    for (const space of spaces) {
      entries.push({
        roomId: space.id,
        avatarId: space.id,
        name: space.name || '(unknown)',
        showsPerson: false,
        partnerName: null,
        kind: 'space',
        isVoice: false,
        isForum: false,
        canSendMessages: false,
        avatarMxc: space.avatarUrl,
        mentions: 0,
        unread: false,
        lastActiveTs: 0,
      });
    }
    return entries;
  }, [rooms, spaces]);
}

export function HighlightedText({ text, query }: { text: string; query: string }) {
  if (!query) return <span>{text}</span>;
  const q = query.toLowerCase();
  const lower = text.toLowerCase();
  const parts: Array<{ text: string; highlighted: boolean }> = [];
  let cursor = 0;
  let idx: number;
  while ((idx = lower.indexOf(q, cursor)) !== -1) {
    if (idx > cursor) parts.push({ text: text.slice(cursor, idx), highlighted: false });
    parts.push({ text: text.slice(idx, idx + q.length), highlighted: true });
    cursor = idx + q.length;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), highlighted: false });
  return (
    <>
      {parts.map((p, i) =>
        p.highlighted ? (
          <mark key={i} className={css.highlight}>
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        )
      )}
    </>
  );
}

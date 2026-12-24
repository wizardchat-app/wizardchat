import type { EntryContent, MediaInfo } from '@wizardchat/core';
import { galleryEntries, type BuildContext } from '@/app/hooks/useTimeline';
import { formatUserId } from '@/util/matrix';
import { entryEventId, personaAvatar, personaColorId, type EventEntry } from './entry';

export type RoomMediaKind = 'image' | 'video';

export interface RoomMediaItem {
  key: string;
  eventId: string;
  entry: EventEntry;
  kind: RoomMediaKind;
  media: MediaInfo;
  senderName: string;
  senderAvatar: string | null;
  senderColorId: string;
  timestamp: number;
}

function isBrowsable(kind: string, media: MediaInfo): kind is RoomMediaKind {
  if (kind === 'video') return true;
  return kind === 'image' && media.mimetype !== 'image/svg+xml';
}

export function mediaKeysOf(events: readonly EventEntry[]): string[] {
  const keys: string[] = [];
  for (const event of events) {
    const { content } = event;
    if (content.type === 'gallery') {
      content.items.forEach((_, i) => keys.push(`${event.id}#${i}`));
    } else {
      keys.push(event.id);
    }
  }
  return keys;
}

export function collectRoomMedia(
  events: readonly EventEntry[],
  ctx: Pick<BuildContext, 'myId' | 'ignoredUsers' | 'lookupMember'>,
  redactedIds: ReadonlySet<string>
): RoomMediaItem[] {
  const out: RoomMediaItem[] = [];
  const shown = events.flatMap((e) => (e.group ? galleryEntries(e, e.group) : e));
  for (const event of shown) {
    const { content } = event;
    if (content.type !== 'image' && content.type !== 'video' && content.type !== 'gallery') {
      continue;
    }
    if (event.sendState === 'failed') continue;
    const eventId = entryEventId(event);
    if (redactedIds.has(eventId)) continue;
    if (event.sender !== ctx.myId && ctx.ignoredUsers.has(event.sender)) continue;
    const member = ctx.lookupMember?.(event.sender);
    const base = {
      eventId,
      senderName:
        event.persona?.displayName ??
        event.senderName ??
        member?.name ??
        formatUserId(event.sender),
      senderAvatar: personaAvatar(event.persona, event.senderAvatar ?? member?.avatarUrl),
      senderColorId: personaColorId(event.persona, event.sender),
      timestamp: event.timestamp,
    };
    if (content.type === 'gallery') {
      content.items.forEach((item, i) => {
        if (!isBrowsable(item.kind, item.media)) return;
        const key = `${event.id}#${i}`;
        out.push({
          ...base,
          key,
          entry: {
            ...event,
            id: key,
            content: { type: item.kind, media: item.media } as EntryContent,
          },
          kind: item.kind,
          media: item.media,
        });
      });
      continue;
    }
    if (!isBrowsable(content.type, content.media)) continue;
    out.push({ ...base, key: event.id, entry: event, kind: content.type, media: content.media });
  }
  return out;
}

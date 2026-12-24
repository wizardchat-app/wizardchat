import type { EntryContent, MediaInfo } from '@wizardchat/core';
import { galleryEntries, type BuildContext } from '@/app/hooks/useTimeline';
import { extractUrls } from '@/util/extractFirstUrl';
import { formatUserId } from '@/util/matrix';
import { entryEventId, entryText, personaAvatar, personaColorId, type EventEntry } from './entry';

export type RoomMediaKind = 'image' | 'video';

export interface SharedItem {
  key: string;
  eventId: string;
  entry: EventEntry;
  senderName: string;
  senderAvatar: string | null;
  senderColorId: string;
  timestamp: number;
}

export interface RoomMediaItem extends SharedItem {
  kind: RoomMediaKind;
  media: MediaInfo;
}

export interface RoomFileItem extends SharedItem {
  media: MediaInfo;
}

export interface RoomLinkItem extends SharedItem {
  url: string;
}

type CollectArgs = [
  events: readonly EventEntry[],
  ctx: Pick<BuildContext, 'myId' | 'ignoredUsers' | 'lookupMember'>,
  redactedIds: ReadonlySet<string>,
];

const SHARED_TYPES = new Set<EntryContent['type']>([
  'image',
  'video',
  'audio',
  'file',
  'gallery',
  'text',
  'notice',
  'emote',
]);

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

function sharedItems(...[events, ctx, redactedIds]: CollectArgs): SharedItem[] {
  const out: SharedItem[] = [];
  for (const event of events.flatMap((e) => (e.group ? galleryEntries(e, e.group) : e))) {
    const { content } = event;
    if (!SHARED_TYPES.has(content.type) || event.sendState === 'failed') continue;
    const eventId = entryEventId(event);
    if (redactedIds.has(eventId)) continue;
    if (event.sender !== ctx.myId && ctx.ignoredUsers.has(event.sender)) continue;
    const member = ctx.lookupMember?.(event.sender);
    const item: SharedItem = {
      key: event.id,
      eventId,
      entry: event,
      senderName:
        event.persona?.displayName ??
        event.senderName ??
        member?.name ??
        formatUserId(event.sender),
      senderAvatar: personaAvatar(event.persona, event.senderAvatar ?? member?.avatarUrl),
      senderColorId: personaColorId(event.persona, event.sender),
      timestamp: event.timestamp,
    };
    if (content.type !== 'gallery') {
      out.push(item);
      continue;
    }
    content.items.forEach(({ kind, media }, i) => {
      const key = `${event.id}#${i}`;
      out.push({
        ...item,
        key,
        entry: { ...event, id: key, content: { type: kind, media } as EntryContent },
      });
    });
  }
  return out;
}

export function collectRoomMedia(...args: CollectArgs): RoomMediaItem[] {
  return sharedItems(...args).flatMap((item) => {
    const { content } = item.entry;
    if (content.type !== 'image' && content.type !== 'video') return [];
    if (!isBrowsable(content.type, content.media)) return [];
    return { ...item, kind: content.type, media: content.media };
  });
}

export function collectRoomFiles(...args: CollectArgs): RoomFileItem[] {
  return sharedItems(...args).flatMap((item) => {
    const { content } = item.entry;
    if (content.type !== 'file' && content.type !== 'audio') return [];
    if (content.media.voice || (content.type === 'audio' && content.media.waveform)) return [];
    return { ...item, media: content.media };
  });
}

export function collectRoomLinks(...args: CollectArgs): RoomLinkItem[] {
  return sharedItems(...args).flatMap((item) => {
    const text = entryText(item.entry);
    if (!text) return [];
    const urls = text.masked
      ? extractUrls(text.masked)
      : extractUrls(text.body, text.html ?? undefined);
    return urls.reverse().map((url) => ({ ...item, key: `${item.key}|${url}`, url }));
  });
}

import { createContext, useContext, useMemo } from 'react';
import { atom, useAtomValue, type PrimitiveAtom } from 'jotai';
import type { EntryContent, MediaInfo, PersonaView, TimelineEntry } from '@wizardchat/core';

export type EventEntry = Extract<TimelineEntry, { kind: 'event' }>;
export type TextEntryContent = Extract<EntryContent, { type: 'text' | 'notice' | 'emote' }>;

export function isEventEntry(entry: TimelineEntry): entry is EventEntry {
  return entry.kind === 'event';
}

export function personaAvatar(
  persona: PersonaView | null | undefined,
  account: string | null | undefined
): string | null {
  if (!persona) return account ?? null;
  return persona.clearsAvatar ? null : (persona.avatarUrl ?? account ?? null);
}

export function personaColorId(persona: PersonaView | null | undefined, senderId: string): string {
  return (persona?.displayName && persona.id) || senderId;
}

export function entryEventId(entry: EventEntry): string {
  return entry.eventId ?? entry.itemKey;
}

export function entryText(entry: EventEntry): TextEntryContent | null {
  const { content } = entry;
  return content.type === 'text' || content.type === 'notice' || content.type === 'emote'
    ? content
    : null;
}

export function entryMedia(entry: EventEntry): MediaInfo | null {
  const { content } = entry;
  switch (content.type) {
    case 'image':
    case 'video':
    case 'audio':
    case 'file':
    case 'sticker':
      return content.media;
    default:
      return null;
  }
}

export function entryMasked(entry: EventEntry): string | null {
  const { content } = entry;
  if (content.type === 'gallery') return content.masked;
  return entryText(entry)?.masked ?? entryMedia(entry)?.captionMasked ?? null;
}

export function mediaLabel(media: MediaInfo): string {
  return media.captionMasked ?? media.caption ?? media.filename;
}

export function entryBody(entry: EventEntry): string {
  const { content } = entry;
  switch (content.type) {
    case 'text':
    case 'notice':
    case 'emote':
    case 'gallery':
      return content.masked ?? content.body;
    case 'sticker':
    case 'location':
      return content.body;
    case 'image':
    case 'video':
    case 'audio':
    case 'file':
      return mediaLabel(content.media);
    case 'poll':
      return content.poll.question;
    default:
      return '';
  }
}

export function entryHtml(entry: EventEntry): string | null {
  return entryText(entry)?.html ?? null;
}

export function entryMsgtype(entry: EventEntry): string | null {
  switch (entry.content.type) {
    case 'text':
    case 'notice':
    case 'emote':
    case 'image':
    case 'video':
    case 'audio':
    case 'file':
    case 'location':
      return `m.${entry.content.type}`;
    case 'verificationRequest':
      return 'm.key.verification.request';
    default:
      return null;
  }
}

export type TimelineEntriesAtom = PrimitiveAtom<ReadonlyMap<string, EventEntry>>;

export const TimelineEntriesContext = createContext<TimelineEntriesAtom>(
  atom<ReadonlyMap<string, EventEntry>>(new Map())
);

export function useTimelineEntry(eventId: string | null | undefined): EventEntry | null {
  const entriesAtom = useContext(TimelineEntriesContext);
  const entryAtom = useMemo(
    () => atom((get) => (eventId && get(entriesAtom).get(eventId)) || null),
    [entriesAtom, eventId]
  );
  return useAtomValue(entryAtom);
}

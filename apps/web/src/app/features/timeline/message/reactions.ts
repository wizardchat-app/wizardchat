import { useTranslation } from 'react-i18next';
import type { ImageGroup, RoomTimeline } from '@wizardchat/core';
import { useToast } from '@/app/hooks/useToast';
import { getErrorMessage } from '@/util/error';
import type { EventEntry } from './entry';

const pending = new Set<string>();

export interface Reaction {
  key: string;
  count: number;
  isOwn: boolean;
  ownEventIds: string[];
  shortcode?: string;
}

export function getReactionSenderIds(events: EventEntry[], key: string): string[] {
  const seen = new Set<string>();
  const senders: string[] = [];
  for (const event of events) {
    for (const reaction of event.reactions) {
      if (reaction.key !== key) continue;
      for (const sender of reaction.senders) {
        if (seen.has(sender)) continue;
        seen.add(sender);
        senders.push(sender);
      }
    }
  }
  return senders;
}

export function buildReactionMap(event: EventEntry): Map<string, Reaction> {
  const reactionMap = new Map<string, Reaction>();
  for (const reaction of event.reactions) {
    if (!reaction.key || reaction.count === 0) continue;
    reactionMap.set(reaction.key, {
      key: reaction.key,
      count: reaction.count,
      isOwn: reaction.mine,
      ownEventIds: reaction.mine ? [event.itemKey] : [],
    });
  }
  return reactionMap;
}

export function buildGroupReactionMap(group: ImageGroup): Map<string, Reaction> {
  const reactionMap = new Map<string, Reaction>();
  for (const reaction of group.reactions) {
    if (!reaction.key || reaction.count === 0) continue;
    reactionMap.set(reaction.key, {
      key: reaction.key,
      count: reaction.count,
      isOwn: reaction.mine,
      ownEventIds: [],
    });
  }
  return reactionMap;
}

async function toggleOnce(timeline: RoomTimeline, itemKey: string, key: string): Promise<void> {
  const pendingKey = `${itemKey}:${key}`;
  if (pending.has(pendingKey)) return;
  pending.add(pendingKey);
  try {
    await timeline.toggleReaction(itemKey, key);
  } finally {
    pending.delete(pendingKey);
  }
}

export async function toggleReaction(
  timeline: RoomTimeline,
  messageEvent: EventEntry,
  key: string
): Promise<void> {
  await toggleOnce(timeline, messageEvent.itemKey, key);
}

export async function toggleGalleryReaction(
  timeline: RoomTimeline,
  galleryEvents: EventEntry[],
  key: string
): Promise<void> {
  const pendingKey = `${galleryEvents.map((e) => e.itemKey).join(',')}:${key}`;
  if (pending.has(pendingKey)) return;
  pending.add(pendingKey);
  try {
    await timeline.toggleGroupReaction(
      galleryEvents.map((e) => e.itemKey),
      key
    );
  } finally {
    pending.delete(pendingKey);
  }
}

export function useReactionHandler(event: EventEntry, timeline: RoomTimeline | null) {
  const { t } = useTranslation();
  const toast = useToast();

  return async (r: Reaction) => {
    if (!timeline) return;
    try {
      await toggleReaction(timeline, event, r.key);
    } catch (err) {
      toast.error(t('timeline.reactFailed', { error: getErrorMessage(err) }));
    }
  };
}

export function useGalleryReactionHandler(
  galleryEvents: EventEntry[],
  timeline: RoomTimeline | null
) {
  const { t } = useTranslation();
  const toast = useToast();

  return async (r: Reaction) => {
    if (!timeline || galleryEvents.length === 0) return;
    try {
      await toggleGalleryReaction(timeline, galleryEvents, r.key);
    } catch (err) {
      toast.error(t('timeline.reactFailed', { error: getErrorMessage(err) }));
    }
  };
}

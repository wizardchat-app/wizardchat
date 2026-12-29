import type { RoomDetails, RoomSettings } from '@wizardchat/core';
import { canSendEvent } from '@/app/data';
import type { EventEntry } from './entry';

export interface MessagePermissions {
  canReply: boolean;
  canEdit: boolean;
  canRedact: boolean;
  canPin: boolean;
  canReact: boolean;
}

export interface RoomPermissions {
  canPin: boolean;
  canSendMessage: boolean;
  canReact: boolean;
  canRedactOwn: boolean;
  canRedactOthers: boolean;
}

export function computeRoomPermissions(
  details: RoomDetails | null,
  settings: RoomSettings | undefined,
  myId: string
): RoomPermissions {
  if (!details) {
    return {
      canPin: false,
      canSendMessage: false,
      canReact: false,
      canRedactOwn: false,
      canRedactOthers: false,
    };
  }
  return {
    canPin: details.permissions.pin,
    canSendMessage: settings ? canSendEvent(settings, myId, 'm.room.message') : true,
    canReact: settings ? canSendEvent(settings, myId, 'm.reaction') : true,
    canRedactOwn: settings ? canSendEvent(settings, myId, 'm.room.redaction') : true,
    canRedactOthers: details.permissions.redactOthers,
  };
}

function getCanRedact(event: EventEntry, perms: RoomPermissions): boolean {
  return (event.isOwn && (perms.canRedactOwn || event.eventId === null)) || perms.canRedactOthers;
}

export function computeMessagePermissions(
  event: EventEntry,
  perms: RoomPermissions
): MessagePermissions {
  if (!perms.canPin && !perms.canSendMessage) {
    return {
      canReply: false,
      canEdit: false,
      canRedact: getCanRedact(event, perms),
      canPin: false,
      canReact: perms.canReact,
    };
  }
  return {
    canReply: perms.canSendMessage,
    canEdit: event.isOwn && perms.canSendMessage,
    canRedact: getCanRedact(event, perms),
    canPin: perms.canPin && event.eventId !== null,
    canReact: perms.canReact,
  };
}

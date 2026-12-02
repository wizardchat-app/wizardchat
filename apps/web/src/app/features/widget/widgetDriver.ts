import {
  EventDirection,
  EventKind,
  WidgetDriver,
  WidgetEventCapability,
  type Capability,
  type IRoomEvent,
  type ISendEventDetails,
} from 'matrix-widget-api';
import type { WizardClient } from '@wizardchat/core';
import { STORAGE_KEY_WIDGET_PERMISSIONS } from '@/const/storageKeys';

const TIMELINE_PREFIX = 'org.matrix.msc2762.timeline:';

export type PermissionPrompt = (
  capabilities: string[]
) => Promise<{ approved: string[]; remember: boolean }>;

/** Capabilities this app can carry out: sending room events, and sending or reading room state. */
export function isSupported(capability: string): boolean {
  const [event] = WidgetEventCapability.findEventCapabilities([capability]);
  if (!event) return false;
  if (event.kind === EventKind.State) return true;
  return event.kind === EventKind.Event && event.direction === EventDirection.Send;
}

function readRemembered(key: string): string[] {
  try {
    const all = JSON.parse(localStorage.getItem(STORAGE_KEY_WIDGET_PERMISSIONS) ?? '{}');
    const list = all?.[key];
    return Array.isArray(list) ? list.filter((c): c is string => typeof c === 'string') : [];
  } catch {
    return [];
  }
}

function writeRemembered(key: string, capabilities: string[]) {
  try {
    const all = JSON.parse(localStorage.getItem(STORAGE_KEY_WIDGET_PERMISSIONS) ?? '{}');
    localStorage.setItem(
      STORAGE_KEY_WIDGET_PERMISSIONS,
      JSON.stringify({ ...all, [key]: capabilities })
    );
  } catch {
    // storage full or unavailable: ask again next time
  }
}

export class WizardWidgetDriver extends WidgetDriver {
  constructor(
    private readonly client: WizardClient,
    private readonly roomId: string,
    private readonly permissionKey: string,
    private readonly prompt: PermissionPrompt
  ) {
    super();
  }

  async validateCapabilities(requested: Set<Capability>): Promise<Set<Capability>> {
    const granted = new Set<Capability>();
    const askable: string[] = [];
    for (const capability of requested) {
      if (capability === `${TIMELINE_PREFIX}${this.roomId}`) granted.add(capability);
      else if (isSupported(capability)) askable.push(capability);
    }
    const remembered = readRemembered(this.permissionKey);
    const missing = askable.filter((c) => !remembered.includes(c));
    let approved = askable.filter((c) => remembered.includes(c));
    if (missing.length > 0) {
      const decision = await this.prompt(missing);
      approved = [...approved, ...decision.approved];
      if (decision.remember) writeRemembered(this.permissionKey, approved);
    }
    for (const capability of approved) granted.add(capability);
    return granted;
  }

  private checkRoom(roomId?: string | null): string {
    const target = roomId ?? this.roomId;
    if (target !== this.roomId) throw new Error('Widgets can only act in their own room');
    return target;
  }

  async sendEvent(
    eventType: string,
    content: unknown,
    stateKey?: string | null,
    roomId?: string | null
  ): Promise<ISendEventDetails> {
    const target = this.checkRoom(roomId);
    const body = (content ?? {}) as Record<string, unknown>;
    if (stateKey !== null && stateKey !== undefined) {
      await this.client.setStateEvent(target, eventType, stateKey, body);
      return { roomId: target, eventId: '' };
    }
    const eventId = await this.client.sendEvent(target, eventType, body);
    return { roomId: target, eventId };
  }

  async readRoomState(
    roomId: string,
    eventType: string,
    stateKey: string | undefined
  ): Promise<IRoomEvent[]> {
    const target = this.checkRoom(roomId);
    const state = (await this.client.roomState(target)) as unknown as IRoomEvent[];
    return state.filter(
      (event) =>
        event.type === eventType && (stateKey === undefined || event.state_key === stateKey)
    );
  }

  async readStateEvents(
    eventType: string,
    stateKey: string | undefined,
    limit: number,
    roomIds?: string[] | null
  ): Promise<IRoomEvent[]> {
    if (roomIds && !roomIds.includes(this.roomId)) return [];
    const events = await this.readRoomState(this.roomId, eventType, stateKey);
    return limit > 0 ? events.slice(0, limit) : events;
  }

  getKnownRooms(): string[] {
    return [this.roomId];
  }
}

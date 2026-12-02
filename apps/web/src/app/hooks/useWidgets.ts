import { useState, useMemo, useCallback, useEffect } from 'react';
import type { Widget, WizardClient } from '@wizardchat/core';

export interface RoomWidget {
  stateKey: string;
  type: string;
  url: string;
  name: string;
  data: Record<string, unknown>;
  creatorUserId: string;
}

function toRoomWidget(widget: Widget): RoomWidget {
  return {
    stateKey: widget.id,
    type: widget.kind,
    url: widget.url ?? '',
    name: widget.name ?? '',
    data: (widget.data as Record<string, unknown>) ?? {},
    creatorUserId: widget.creator ?? '',
  };
}

export function useWidgets(client: WizardClient | null, roomId: string | null) {
  const [roomWidgets, setRoomWidgets] = useState<Widget[] | null>(null);

  useEffect(() => {
    setRoomWidgets(null);
    if (!client || !roomId) return;
    const subscription = client.watchWidgets(roomId, setRoomWidgets);
    return () => subscription.cancel();
  }, [client, roomId]);

  const widgets = useMemo(
    () => (roomWidgets ?? []).filter((w) => !!w.kind).map(toRoomWidget),
    [roomWidgets]
  );

  const removeWidget = useCallback(
    async (stateKey: string) => {
      if (!client || !roomId) return;
      await client.removeWidget(roomId, stateKey);
    },
    [client, roomId]
  );

  const addWidget = useCallback(
    async (template: string, name: string, link: string | null) => {
      if (!client || !roomId) return;
      await client.addWidget(roomId, template, name, link);
    },
    [client, roomId]
  );

  const editWidget = useCallback(
    async (stateKey: string, name: string, url: string) => {
      if (!client || !roomId) return;
      await client.editWidget(roomId, stateKey, name, url);
    },
    [client, roomId]
  );

  return { widgets, loaded: roomWidgets !== null, removeWidget, addWidget, editWidget };
}

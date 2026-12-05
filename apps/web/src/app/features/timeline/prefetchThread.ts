import type { WizardClient } from '@wizardchat/core';

const HOVER_MS = 150;
const AGAIN_AFTER_MS = 60_000;

const prefetched = new Map<string, number>();
let pending: ReturnType<typeof setTimeout> | undefined;

function prefetchThread(client: WizardClient, roomId: string, rootId: string) {
  const key = `${roomId}|${rootId}`;
  const now = Date.now();
  if ((prefetched.get(key) ?? 0) > now - AGAIN_AFTER_MS) return;
  prefetched.set(key, now);
  client.prefetchThread(roomId, rootId).catch(() => prefetched.delete(key));
}

export function prefetchThreadOnHover(client: WizardClient, roomId: string, rootId: string) {
  return {
    onMouseEnter: () => {
      clearTimeout(pending);
      pending = setTimeout(() => prefetchThread(client, roomId, rootId), HOVER_MS);
    },
    onMouseLeave: () => clearTimeout(pending),
  };
}

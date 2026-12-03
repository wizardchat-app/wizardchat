/** `@wizardchat/core` in the desktop app: the core runs natively in the Tauri process */
import { Channel, invoke } from '@tauri-apps/api/core';
import { dispatchEvent, ensure, setTransport } from './runtime';
import { frame, unframe } from './framing';

export * from './api.gen';

setTransport(async () => {
  const events = new Channel<string>();
  events.onmessage = (message) => {
    const split = message.indexOf(':');
    dispatchEvent(Number(message.slice(0, split)), message.slice(split + 1));
  };
  // Also drops whatever a previous page load left behind
  await invoke('rpc_connect', { events });
  return {
    async call(method, self, args) {
      return unframe(await invoke<ArrayBuffer>('rpc_call', frame(method, self, args)));
    },
    release: (handle) => void invoke('rpc_release', { handle }).catch(() => {}),
    cancel: (listener) => void invoke('rpc_cancel', { listener }).catch(() => {}),
  };
});

/** Attaches to the core; every call also waits for it */
export default function init(): Promise<void> {
  return ensure();
}

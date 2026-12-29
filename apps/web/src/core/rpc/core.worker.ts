import initWasm, { Core, setLogSink } from '@wizardchat/core-wasm';
import type { WorkerReply, WorkerRequest } from './workerProtocol';

const scope = self as unknown as {
  postMessage(message: WorkerReply, transfer: Transferable[]): void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
};

const reply = (message: WorkerReply, transfer: Transferable[] = []) =>
  scope.postMessage(message, transfer);

// Results are moved, not copied; only buffers a view fully owns can be moved
function ownBuffers(blobs: Uint8Array[]): Transferable[] {
  const buffers = new Set<ArrayBuffer>();
  for (const blob of blobs) {
    const { buffer } = blob;
    if (
      buffer instanceof ArrayBuffer &&
      blob.byteOffset === 0 &&
      blob.byteLength === buffer.byteLength
    ) {
      buffers.add(buffer);
    }
  }
  return [...buffers];
}

const TIME_ZONE_TTL_MS = 60_000;

// SDK workaround (0.21): the SDK's date library can't cache the time zone in wasm and reads it for every message on each timeline update
function cacheTimeZone() {
  let options: Intl.ResolvedDateTimeFormatOptions | null = null;
  let expires = 0;
  Intl.DateTimeFormat = new Proxy(Intl.DateTimeFormat, {
    construct(target, args: ConstructorParameters<typeof Intl.DateTimeFormat>) {
      const isDefault = args[0]?.toString() === '' && Object.keys(args[1] ?? {}).length === 0;
      if (!isDefault) return new target(...args);
      const now = Date.now();
      if (!options || now >= expires || now < expires - TIME_ZONE_TTL_MS) {
        options = new target().resolvedOptions();
        expires = now + TIME_ZONE_TTL_MS;
      }
      const resolved = options;
      return { resolvedOptions: () => resolved };
    },
  });
}
cacheTimeZone();

const ready = initWasm().then(() => {
  setLogSink((line) => reply({ type: 'log', line }));
  return new Core((listener, json) => reply({ type: 'event', listener, json }));
});

scope.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  const core = await ready;
  switch (message.type) {
    case 'call':
      try {
        const [json, ...blobs] = await core.call(
          message.method,
          message.self ?? undefined,
          message.json,
          message.blobs
        );
        reply({ type: 'result', id: message.id, json, blobs }, ownBuffers(blobs));
      } catch (error) {
        reply({ type: 'error', id: message.id, error });
      }
      break;
    case 'release':
      core.release(message.handle);
      break;
    case 'cancel':
      core.cancel(message.listener);
      break;
  }
};

ready.then(
  () => reply({ type: 'ready' }),
  (error) => reply({ type: 'failed', error: String(error) })
);

import { dispatchEvent, setTransport, type Encoded, type HandleRef } from './runtime';
import { frame, unframe } from './framing';

export interface LoopbackHello {
  client: HandleRef;
  request: unknown;
}

export interface LoopbackLink {
  hello: LoopbackHello;
  send(data: unknown): void;
  onControl(listener: (data: unknown) => void): void;
  onEnd(listener: (appGone: boolean) => void): void;
  close(): void;
}

type ServerMessage =
  | { t: 'hello'; client: HandleRef | { error: string }; request: unknown }
  | { t: 'event'; l: number; j: string }
  | { t: 'control'; data: unknown }
  | { t: 'end' };

export function connectLoopback(url: string): Promise<LoopbackLink> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.binaryType = 'arraybuffer';
    const pending = new Map<
      number,
      { resolve: (value: Encoded) => void; reject: (error: unknown) => void }
    >();
    let nextId = 1;
    let controlListener: ((data: unknown) => void) | null = null;
    let endListener: ((appGone: boolean) => void) | null = null;
    const early: unknown[] = [];
    let endedEarly: boolean | null = null;
    const ended = (appGone: boolean) => {
      if (endListener) endListener(appGone);
      else endedEarly ??= appGone;
    };
    let closed = false;
    const sendText = (message: unknown) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    };

    socket.onmessage = (event: MessageEvent<ArrayBuffer | string>) => {
      if (typeof event.data !== 'string') {
        const view = new DataView(event.data);
        const id = view.getUint32(0, true);
        const call = pending.get(id);
        pending.delete(id);
        if (!call) return;
        const body = event.data.slice(5);
        if (view.getUint8(4) === 1) call.resolve(unframe(body));
        else call.reject(new TextDecoder().decode(body));
        return;
      }
      const message = JSON.parse(event.data) as ServerMessage;
      switch (message.t) {
        case 'hello': {
          if ('error' in message.client) {
            reject(new Error(message.client.error));
            socket.close();
            return;
          }
          setTransport(async () => ({
            call(method, self, args) {
              const id = nextId++;
              const body = frame(method, self, args);
              const packet = new Uint8Array(4 + body.length);
              new DataView(packet.buffer).setUint32(0, id, true);
              packet.set(body, 4);
              return new Promise<Encoded>((res, rej) => {
                if (closed) {
                  rej('{"code":"sdk","message":"the app closed"}');
                  return;
                }
                pending.set(id, { resolve: res, reject: rej });
                socket.send(packet);
              });
            },
            release: (handle) => sendText({ t: 'release', handle }),
            cancel: (listener) => sendText({ t: 'cancel', listener }),
          }));
          resolve({
            hello: { client: message.client, request: message.request },
            send: (data) => sendText({ t: 'control', data }),
            onControl: (listener) => {
              controlListener = listener;
              early.splice(0).forEach(listener);
            },
            onEnd: (listener) => {
              endListener = listener;
              if (endedEarly !== null) listener(endedEarly);
            },
            close: () => socket.close(),
          });
          break;
        }
        case 'event':
          dispatchEvent(message.l, message.j);
          break;
        case 'control':
          if (controlListener) controlListener(message.data);
          else early.push(message.data);
          break;
        case 'end':
          ended(false);
          break;
      }
    };
    socket.onerror = () => reject(new Error('could not reach the app'));
    socket.onclose = () => {
      reject(new Error('could not reach the app'));
      if (closed) return;
      closed = true;
      pending.forEach(({ reject: fail }) => fail('{"code":"sdk","message":"the app closed"}'));
      pending.clear();
      ended(true);
    };
  });
}

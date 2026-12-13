import type { useStore } from 'jotai';
import { allJoinedSpacesAtom, roomsAtom } from '@/app/data';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import i18n from '@/i18n';
import { parseMatrixToUrl } from '@/util/matrixTo';

type Store = ReturnType<typeof useStore>;

const linkNames = new Map<string, string | null>();
const pendingNames = new Map<string, Promise<string | null>>();

function linkNameKey(roomId: string): string {
  return `${getMatrixClientOrNull()?.userId() ?? ''}|${roomId}`;
}

function lookupLinkName(roomId: string, via: string[]): Promise<string | null> {
  const key = linkNameKey(roomId);
  const pending = pendingNames.get(key);
  if (pending) return pending;
  const client = getMatrixClientOrNull();
  if (!client) return Promise.resolve(null);
  const lookup = client
    .roomLinkName(roomId, via.length > 0 ? via : null)
    .then((name) => {
      linkNames.set(key, name);
      return name;
    })
    .catch(() => null)
    .finally(() => pendingNames.delete(key));
  pendingNames.set(key, lookup);
  return lookup;
}

function joinedRoomName(id: string, store: Store): string | null {
  const room = store.get(roomsAtom).find((r) => r.id === id || r.canonicalAlias === id);
  if (room?.name) return room.name;
  return store.get(allJoinedSpacesAtom).find((s) => s.id === id)?.name || null;
}

export function knownRoomName(url: string, store: Store): string | null {
  const target = parseMatrixToUrl(url);
  if (target?.kind !== 'room') return null;
  const id = target.roomIdOrAlias;
  return joinedRoomName(id, store) || linkNames.get(linkNameKey(id)) || null;
}

function nameRoomPill(a: HTMLAnchorElement, name: string): void {
  const room = name.startsWith('#') ? name : `#${name}`;
  a.dataset.named = 'true';
  a.textContent = a.dataset.event ? i18n.t('link.messageIn', { room }) : room;
}

function nameRoomPills(root: ParentNode, store: Store): void {
  for (const a of root.querySelectorAll<HTMLAnchorElement>('a.room-pill:not([data-named])')) {
    const href = a.getAttribute('href') ?? '';
    const target = parseMatrixToUrl(href);
    if (target?.kind !== 'room') continue;
    const name =
      joinedRoomName(target.roomIdOrAlias, store) ||
      (a.dataset.lookup ? linkNames.get(linkNameKey(target.roomIdOrAlias)) : null);
    if (name) {
      nameRoomPill(a, name);
      continue;
    }
    if (a.dataset.lookup !== 'true') continue;
    a.dataset.lookup = 'started';
    lookupLinkName(target.roomIdOrAlias, target.viaServers).then((found) => {
      if (found && a.isConnected && !a.dataset.named) nameRoomPill(a, found);
    });
  }
}

export function watchRoomPills(root: ParentNode, store: Store): () => void {
  nameRoomPills(root, store);
  if (!root.querySelector('a.room-pill:not([data-named])')) return () => {};
  const update = () => nameRoomPills(root, store);
  const unsubRooms = store.sub(roomsAtom, update);
  const unsubSpaces = store.sub(allJoinedSpacesAtom, update);
  return () => {
    unsubRooms();
    unsubSpaces();
  };
}

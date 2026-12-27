import { useLayoutEffect, useMemo } from 'react';
import { useStore, type WritableAtom } from 'jotai';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  closedNavCategoriesAtom,
  currentSpaceIdAtom,
  lastRoomByContextAtom,
  pinnedSubSpacesAtom,
  spaceSettingsRoomIdAtom,
  spaceTreeOpenAtom,
} from '@/app/store/atoms';
import { useAllJoinedSpaces } from '@/app/data';

/** Moves the user and what is saved per space to the new space once an upgraded one is replaced */
export function useFollowSpaceUpgrades() {
  const store = useStore();
  const navigate = useNavigate();
  const location = useLocation();
  const spaces = useAllJoinedSpaces();
  const upgrades = useMemo(
    () => spaces.flatMap((space) => space.replaces.map((old) => [old, space.id] as const)),
    [spaces]
  );

  useLayoutEffect(() => {
    if (upgrades.length === 0) return;
    const follow = <T>(value: T): T => {
      const before = JSON.stringify(value);
      if (before === undefined) return value;
      const after = upgrades.reduce((text, [old, id]) => text.replaceAll(old, id), before);
      return after === before ? value : (JSON.parse(after) as T);
    };
    const update = <T>(target: WritableAtom<T, [T], void>) => {
      const value = store.get(target);
      const next = follow(value);
      if (next !== value) store.set(target, next);
    };

    if (upgrades.some(([old]) => old === store.get(spaceSettingsRoomIdAtom)))
      store.set(spaceSettingsRoomIdAtom, null);
    update(currentSpaceIdAtom);
    update(lastRoomByContextAtom);
    update(pinnedSubSpacesAtom);
    update(closedNavCategoriesAtom);
    update(spaceTreeOpenAtom);

    const path = decodeURIComponent(location.pathname);
    const nextPath = path.startsWith('/space/') ? follow(path) : path;
    const state: unknown = follow(location.state);
    if (nextPath === path && state === location.state) return;
    navigate(
      nextPath === path
        ? location.pathname
        : `/space/${encodeURIComponent(nextPath.slice('/space/'.length))}`,
      { replace: true, state }
    );
  }, [upgrades, location, navigate, store]);
}

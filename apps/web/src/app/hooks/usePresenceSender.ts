import { useEffect, useState } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import type { WizardClient } from '@wizardchat/core';
import { presenceOverrideAtom, presenceMapAtom, ownCustomStatusAtom } from '@/app/store/atoms';
import { isInCallAtom } from '@/app/store/atoms/call';
import { useSyncReady } from './useSync';

const IDLE_TIMEOUT_MS = 5 * 60 * 1000; // 5min
const ACTIVITY_EVENTS = ['mousemove', 'keydown', 'pointerdown', 'scroll', 'focus'] as const;

type PresenceValue = 'online' | 'unavailable' | 'offline';

function useInputIdle(watch: boolean): boolean {
  const [idle, setIdle] = useState(false);

  useEffect(() => {
    if (!watch) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onActivity = () => {
      clearTimeout(timer);
      setIdle(false);
      timer = setTimeout(() => setIdle(true), IDLE_TIMEOUT_MS);
    };
    onActivity();
    for (const evt of ACTIVITY_EVENTS) {
      window.addEventListener(evt, onActivity, { passive: true });
    }
    return () => {
      clearTimeout(timer);
      setIdle(false);
      for (const evt of ACTIVITY_EVENTS) {
        window.removeEventListener(evt, onActivity);
      }
    };
  }, [watch]);

  return idle;
}

function useSystemIdle(): { seesInput: boolean; away: boolean } {
  const [state, setState] = useState({ seesInput: false, away: false });

  useEffect(() => {
    const desktop = window.desktopAPI;
    if (!desktop?.watchSystemIdle || !desktop.onSystemAway) return;
    const stop = desktop.onSystemAway((away) => setState((prev) => ({ ...prev, away })));
    desktop.watchSystemIdle(IDLE_TIMEOUT_MS).then(setState, () => {});
    return stop;
  }, []);

  return state;
}

function useAway(auto: boolean): boolean {
  const system = useSystemIdle();
  const inCall = useAtomValue(isInCallAtom);
  const inputIdle = useInputIdle(auto && !system.seesInput && !system.away);
  if (window.desktopAPI && inCall) return false;
  return system.away || inputIdle;
}

export function usePresenceSender(client: WizardClient | null | undefined): void {
  const customStatus = useAtomValue(ownCustomStatusAtom);
  const statusText = customStatus?.text ?? '';
  const override = useAtomValue(presenceOverrideAtom);
  const setPresenceMap = useSetAtom(presenceMapAtom);
  const syncReady = useSyncReady();
  const away = useAway(override === 'auto');
  const state: PresenceValue = override !== 'auto' ? override : away ? 'unavailable' : 'online';

  useEffect(() => {
    if (!client || !syncReady) return;
    // A PUT without status_msg clears it, so always send the current one (none while invisible)
    client.setPresence(state, state === 'offline' ? '' : statusText).catch(() => {});
    // Update UI everywhere (member list, profile popups, etc.) immediately,
    // not just after the next sync round-trip.
    const ownId = client.userId();
    if (ownId) {
      setPresenceMap((prev) => (prev[ownId] === state ? prev : { ...prev, [ownId]: state }));
    }
  }, [client, syncReady, state, statusText, setPresenceMap]);
}

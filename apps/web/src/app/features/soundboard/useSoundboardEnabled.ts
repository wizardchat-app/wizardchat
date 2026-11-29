import { useEffect, useState } from 'react';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import { SOUNDBOARD_SETTINGS_EVENT, isSoundboardEnabled } from '@/call/soundboard';

export function useSoundboardEnabled(roomId: string | null | undefined): boolean {
  const [enabled, setEnabled] = useState(true);
  useEffect(() => {
    const client = getMatrixClientOrNull();
    if (!client || !roomId) return;
    let active = true;
    const load = () =>
      void isSoundboardEnabled(client, roomId).then((value) => {
        if (active) setEnabled(value);
      });
    const onState = (e: Event) => {
      const { detail } = e as CustomEvent<{ roomId: string; eventType: string }>;
      if (detail.roomId === roomId && detail.eventType === SOUNDBOARD_SETTINGS_EVENT) load();
    };
    load();
    window.addEventListener('wizardchat:state', onState);
    return () => {
      active = false;
      window.removeEventListener('wizardchat:state', onState);
    };
  }, [roomId]);
  return enabled;
}

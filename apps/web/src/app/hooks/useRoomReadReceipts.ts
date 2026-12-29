import { useCallback, useRef } from 'react';
import { useAtomValue } from 'jotai';
import type { RoomTimeline } from '@wizardchat/core';
import { sendReadReceiptsAtom } from '@/app/store/atoms/settings';

export function useRoomReadReceipts(
  timeline: RoomTimeline | null,
  latestEventId: string | null
): () => void {
  const sendReadReceipts = useAtomValue(sendReadReceiptsAtom);
  const lastEventIdRef = useRef<string | null>(null);
  const latestRef = useRef(latestEventId);
  latestRef.current = latestEventId;

  return useCallback(() => {
    const latest = latestRef.current;
    if (!timeline || !latest || latest === lastEventIdRef.current) return;
    lastEventIdRef.current = latest;
    timeline.markAsRead(!sendReadReceipts).catch(() => {
      if (lastEventIdRef.current === latest) lastEventIdRef.current = null;
    });
  }, [timeline, sendReadReceipts]);
}

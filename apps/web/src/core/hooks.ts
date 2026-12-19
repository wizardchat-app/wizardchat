import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  RoomTimeline,
  TimelineEntry,
  TimelineKind,
  TypingUser,
  WizardClient,
} from '@wizardchat/core';
import { applyDiffs } from './listDiff';

const PAGE = 30;
const MAIN: TimelineKind = { type: 'main' };

/** The live timeline of a room (or one of its threads, or its pinned messages) */
export function useTimeline(
  client: WizardClient,
  roomId: string,
  kind: TimelineKind = MAIN,
  enabled = true
) {
  const kindKey = JSON.stringify(kind);
  const [entries, setEntries] = useState<TimelineEntry[]>([]);
  const [atStart, setAtStart] = useState(false);
  const [loading, setLoading] = useState(false);
  const [live, setLive] = useState(true);
  const [openAt, setOpenAt] = useState<string | null>(null);
  const timelineRef = useRef<RoomTimeline | null>(null);
  const [timeline, setTimeline] = useState<RoomTimeline | null>(null);

  useEffect(() => {
    let cancelled = false;
    let subscription: { cancel(): void } | null = null;
    setEntries([]);
    setAtStart(false);
    setLive(true);
    setOpenAt(null);
    if (!enabled) return;
    const parsed = JSON.parse(kindKey) as TimelineKind;
    void client.timelineOf(roomId, parsed).then(async (timeline) => {
      if (cancelled) return;
      timelineRef.current = timeline;
      setTimeline(timeline);
      subscription =
        parsed.type === 'unread'
          ? timeline.watchShown((update) => {
              setLive(update.live);
              if (update.openAt) setOpenAt(update.openAt);
              setEntries((list) => applyDiffs(list, update.diffs));
            })
          : timeline.watch((diffs) => setEntries((list) => applyDiffs(list, diffs)));
      setLoading(true);
      setAtStart(await timeline.paginateBack(PAGE).catch(() => false));
      setLoading(false);
    });
    return () => {
      cancelled = true;
      subscription?.cancel();
      timelineRef.current = null;
      setTimeline(null);
    };
  }, [client, roomId, kindKey, enabled]);

  const loadOlder = useCallback(async () => {
    const timeline = timelineRef.current;
    if (!timeline || loading || atStart) return;
    setLoading(true);
    setAtStart(await timeline.paginateBack(PAGE).catch(() => false));
    setLoading(false);
  }, [loading, atStart]);

  return { entries, atStart, loading, loadOlder, timeline, live, openAt };
}

/** Other users typing in the room, while the timeline is open */
export function useTypingUsers(timeline: RoomTimeline | null) {
  const [users, setUsers] = useState<TypingUser[]>([]);
  useEffect(() => {
    setUsers([]);
    if (!timeline) return;
    const subscription = timeline.watchTyping(setUsers);
    return () => subscription.cancel();
  }, [timeline]);
  return users;
}

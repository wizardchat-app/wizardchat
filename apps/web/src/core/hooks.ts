import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  RoomTimeline,
  TimelineDisplay,
  TimelineEntry,
  TimelineKind,
  TypingUser,
  WizardClient,
} from '@wizardchat/core';
import { applyDiffs } from './listDiff';

const PAGE = 30;
const MAIN: TimelineKind = { type: 'main' };

const opening = new WeakMap<WizardClient, Map<string, Promise<RoomTimeline>>>();

export function openingTimeline(
  client: WizardClient,
  roomId: string
): Promise<RoomTimeline> | undefined {
  return opening.get(client)?.get(roomId);
}

function trackOpening(client: WizardClient, roomId: string, promise: Promise<RoomTimeline>) {
  const rooms = opening.get(client) ?? new Map<string, Promise<RoomTimeline>>();
  opening.set(client, rooms);
  rooms.set(roomId, promise);
  return () => {
    if (rooms.get(roomId) === promise) rooms.delete(roomId);
  };
}

/** The live timeline of a room (or one of its threads, or its pinned messages) */
export function useTimeline(
  client: WizardClient,
  roomId: string,
  kind: TimelineKind = MAIN,
  enabled = true,
  display?: TimelineDisplay
) {
  const kindKey = JSON.stringify(kind);
  const displayKey = display ? JSON.stringify(display) : null;
  const displayRef = useRef(displayKey);
  displayRef.current = displayKey;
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
    const promise = client.timelineOf(roomId, parsed);
    const opened =
      parsed.type === 'main' || parsed.type === 'unread'
        ? trackOpening(client, roomId, promise)
        : () => {};
    promise.catch(opened);
    void promise.then(async (timeline) => {
      if (cancelled) return opened();
      if (displayRef.current) {
        await timeline
          .setDisplay(JSON.parse(displayRef.current) as TimelineDisplay)
          .catch(() => undefined);
        if (cancelled) return opened();
      }
      timelineRef.current = timeline;
      setTimeline(timeline);
      opened();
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

  useEffect(() => {
    if (!timeline || !displayKey) return;
    void timeline.setDisplay(JSON.parse(displayKey) as TimelineDisplay).catch(() => undefined);
  }, [timeline, displayKey]);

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

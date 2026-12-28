import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import type { CallSnapshot } from '@/call/media';
import { userIdAtom } from '@/app/store/atoms';
import { ParticipantAvatar } from '@/app/features/voice/VoiceParticipants';
import { liveStateByUser, shownParticipants, useCallSnapshot } from './stage/useCallSnapshot';
import { useMemberLookup } from './useMemberLookup';
import * as css from './CallUsers.css';

export function CallUsers() {
  const snapshot = useCallSnapshot();
  const myUserId = useAtomValue(userIdAtom);
  const userIds = [...new Set(shownParticipants(snapshot).map((p) => p.userId))].filter(
    (userId) => userId !== myUserId
  );

  if (!snapshot || userIds.length === 0) return null;
  return <CallUsersRow snapshot={snapshot} userIds={userIds} />;
}

function CallUsersRow({ snapshot, userIds }: { snapshot: CallSnapshot; userIds: string[] }) {
  const { t } = useTranslation();
  const lookup = useMemberLookup(snapshot.roomId);
  const live = useMemo(() => liveStateByUser(snapshot), [snapshot]);
  const rowRef = useRef<HTMLDivElement>(null);
  const [slots, setSlots] = useState(0);

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const measure = () =>
      setSlots(Math.floor((row.clientWidth + css.AVATAR_GAP) / (css.AVATAR_SIZE + css.AVATAR_GAP)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, []);

  const visible = userIds.length > slots ? userIds.slice(0, Math.max(0, slots - 1)) : userIds;
  const rest = userIds.length - visible.length;

  return (
    <div className={css.divider}>
      <div ref={rowRef} className={css.row}>
        {visible.map((userId) => {
          const { name, avatarUrl } = lookup(userId);
          return (
            <ParticipantAvatar
              key={userId}
              participant={{ userId, name, mxcAvatar: avatarUrl }}
              roomId={snapshot.roomId}
              size="sm"
              className={live.get(userId)?.speaking ? css.userSpeaking : css.user}
            />
          );
        })}
        {rest > 0 && (
          <span className={css.more} aria-label={t('nav.morePeople', { count: rest })}>
            +{rest}
          </span>
        )}
      </div>
    </div>
  );
}

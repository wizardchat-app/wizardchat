import { useCallback, useEffect, useState } from 'react';
import { useAtom, useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import type { WizardClient } from '@wizardchat/core';
import { useRoom } from '@/app/data';
import { openPostAtom, pendingEventJumpAtom } from '@/app/store/atoms';
import { sendReadReceiptsAtom } from '@/app/store/atoms/settings';
import { useRoomThreadsUnread } from '@/app/hooks/useHasUnreadThreads';
import { useToast } from '@/app/hooks/useToast';
import { RoomHeader } from '@/app/features/timeline';
import { RoomUpgradeBanner } from '@/app/features/timeline/RoomUpgradeBanner';
import { NewPostModal } from './NewPostModal';
import { ThreadListPanel } from './ThreadListPanel';
import { ThreadPanel } from './ThreadPanel';
import * as css from './ForumRoom.css';

/** New posts are main timeline messages, so seeing the list reads the room */
function useReadPosts(client: WizardClient, roomId: string, visible: boolean): number | null {
  const sendReadReceipts = useAtomValue(sendReadReceiptsAtom);
  const [newSince, setNewSince] = useState<number | null>(null);
  const room = useRoom(roomId);
  const unread = !!room && (room.unreadMessages > 0 || room.unreadMentions > 0);
  const lastActivity = room?.lastActivity;

  useEffect(() => {
    if (!visible || !unread) return;
    let done = false;
    const read = async () => {
      if (done || !document.hasFocus()) return;
      done = true;
      const timeline = await client.timelineOf(roomId, { type: 'unread' });
      const start = await timeline.unreadStart();
      const since = start?.timestamp;
      if (typeof since === 'number') setNewSince((prev) => prev ?? since);
      await timeline.markAsRead(!sendReadReceipts);
    };
    const tryRead = () => {
      read().catch((err) => console.error('[ForumRoom] marking the posts as read failed', err));
    };
    tryRead();
    window.addEventListener('focus', tryRead);
    return () => {
      done = true;
      window.removeEventListener('focus', tryRead);
    };
  }, [client, roomId, visible, unread, lastActivity, sendReadReceipts]);

  return newSince;
}

export function ForumRoom({ client, roomId }: { client: WizardClient; roomId: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [openPosts, setOpenPost] = useAtom(openPostAtom);
  const postId = openPosts[roomId] ?? null;
  const [pendingJump, setPendingJump] = useAtom(pendingEventJumpAtom);
  const [composing, setComposing] = useState(false);
  // Keeps the unread dots on the posts up to date
  useRoomThreadsUnread(roomId);
  const newSince = useReadPosts(client, roomId, postId === null);

  const showPost = useCallback(
    (rootEventId: string | null) => setOpenPost({ roomId, rootEventId }),
    [roomId, setOpenPost]
  );
  const showPostOf = useCallback(
    (eventId: string) => {
      client
        .postOf(roomId, eventId)
        .then(showPost)
        .catch(() => toast.error(t('timeline.messageNotFound')));
    },
    [client, roomId, showPost, toast, t]
  );

  useEffect(() => {
    if (pendingJump?.roomId !== roomId) return;
    setPendingJump(null);
    showPostOf(pendingJump.eventId);
  }, [pendingJump, roomId, setPendingJump, showPostOf]);

  return (
    <div className={css.forum}>
      <RoomUpgradeBanner client={client} roomId={roomId} />
      <RoomHeader client={client} roomId={roomId} onJumpToEvent={showPostOf} />
      <div className={css.content}>
        <div className={postId ? css.paneHidden : css.pane} inert={postId !== null}>
          <ThreadListPanel
            client={client}
            roomId={roomId}
            className={css.panel}
            onSelectThread={showPost}
            forum={{ active: postId === null, newSince, onNewPost: () => setComposing(true) }}
          />
        </div>
        {postId && (
          <div className={css.pane}>
            <ThreadPanel
              key={postId}
              client={client}
              roomId={roomId}
              rootEventId={postId}
              className={css.panel}
              onJumpToRoomEvent={showPostOf}
              onBack={() => showPost(null)}
              fillsRoom
            />
          </div>
        )}
      </div>
      <NewPostModal
        client={client}
        roomId={roomId}
        open={composing}
        onClose={() => setComposing(false)}
        onSent={(eventId) => {
          setComposing(false);
          showPost(eventId);
        }}
      />
    </div>
  );
}

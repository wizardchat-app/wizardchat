import type { ReactNode } from 'react';
import { useAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { ChatDotsIcon, ImagesIcon } from '@phosphor-icons/react';
import { Tooltip } from '@/app/components/Tooltip';
import { mediaPanelOpenAtom, threadsPanelViewAtom } from '@/app/store/atoms';
import { useRoomThreadsUnread } from '@/app/hooks/useHasUnreadThreads';
import * as css from './RoomHeader.css';

export function ThreadsDotIcon({ roomId, children }: { roomId: string; children: ReactNode }) {
  const { unread, mentions } = useRoomThreadsUnread(roomId);
  return (
    <span className={css.headerThreadIconWrap}>
      {children}
      {unread && (
        <span className={mentions > 0 ? css.headerThreadDotMention : css.headerThreadDot} />
      )}
    </span>
  );
}

interface Props {
  roomId: string;
  className?: string;
  activeClassName?: string;
  hideThreads?: boolean;
}

export function RoomPanelButtons({
  roomId,
  className = css.headerBtn,
  activeClassName = css.headerBtnActive,
  hideThreads = false,
}: Props) {
  const { t } = useTranslation();
  const [mediaOpen, setMediaOpen] = useAtom(mediaPanelOpenAtom);
  const [threadsView, setThreadsView] = useAtom(threadsPanelViewAtom);

  return (
    <>
      <Tooltip content={t('timeline.mediaLinksAndDocs')}>
        <button
          type="button"
          className={mediaOpen ? activeClassName : className}
          aria-label={t('timeline.mediaLinksAndDocs')}
          onClick={() => setMediaOpen((v) => !v)}
        >
          <ImagesIcon size={16} weight={mediaOpen ? 'fill' : 'regular'} />
        </button>
      </Tooltip>
      {!hideThreads && (
        <Tooltip content={t('timeline.threads')}>
          <button
            type="button"
            className={threadsView ? activeClassName : className}
            aria-label={t('timeline.threads')}
            onClick={() => setThreadsView((prev) => (prev ? null : { type: 'list' }))}
          >
            <ThreadsDotIcon roomId={roomId}>
              <ChatDotsIcon size={16} weight={threadsView ? 'fill' : 'regular'} />
            </ThreadsDotIcon>
          </button>
        </Tooltip>
      )}
    </>
  );
}

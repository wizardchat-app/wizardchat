import type { Icon } from '@phosphor-icons/react';
import { CompassIcon } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { useCanJoinMore } from '@/app/features/space/useCanJoinMore';
import * as itemCss from './ChatListItem.css';
import * as css from './RoomListPanel.css';

interface RoomListNavRowProps {
  icon: Icon;
  label: string;
  isActive: boolean;
  onClick: () => void;
}

export function RoomListNavRow({ icon: RowIcon, label, isActive, onClick }: RoomListNavRowProps) {
  return (
    <div className={css.overviewNav}>
      <button
        type="button"
        className={`${itemCss.roomItem} ${css.overviewItem}`}
        data-active={isActive}
        aria-current={isActive ? 'page' : undefined}
        onClick={onClick}
      >
        <span className={itemCss.avatarWrap}>
          <span className={`${itemCss.chatAvatar} ${css.overviewIcon}`}>
            <RowIcon size={20} weight={isActive ? 'fill' : 'regular'} />
          </span>
        </span>
        <span className={itemCss.chatTextContent}>{label}</span>
      </button>
    </div>
  );
}

export function BrowseRoomsRow({
  spaceId,
  isActive,
  onClick,
}: {
  spaceId: string;
  isActive: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation();
  const canJoinMore = useCanJoinMore(spaceId);
  if (!canJoinMore) return null;
  return (
    <RoomListNavRow
      icon={CompassIcon}
      label={t('space.browseRooms')}
      isActive={isActive}
      onClick={onClick}
    />
  );
}

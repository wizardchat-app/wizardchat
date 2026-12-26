import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CaretDownIcon,
  DotsThreeVerticalIcon,
  HashStraightIcon,
  PlusIcon,
  SpeakerHighIcon,
  StackIcon,
  StarIcon,
  UsersIcon,
} from '@phosphor-icons/react';
import { CaretDoubleRightIcon } from '@/app/components/icons/directional';
import { Avatar } from '@/app/components/Avatar';
import { Button, IconButton } from '@/app/components/Button';
import { Tooltip } from '@/app/components/Tooltip';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import type { ContextMenuItem } from '@/app/features/contextMenu/contextMenuAtom';
import type { SpaceRoomEntry, SpaceSection } from '@/app/features/space/spaceLevel';
import { useContextMenu } from '@/app/hooks/useContextMenu';
import { isVoiceRoom } from '@/util/matrix';
import * as css from './SpaceOverview.css';
import * as treeCss from './SpaceTree.css';

export interface SpaceOverviewActions {
  joiningRooms: Set<string>;
  onSelect: (roomId: string) => void;
  onJoin: (roomId: string, viaServers: string[]) => void;
  onKnock: (roomId: string, viaServers: string[]) => void;
  onOpenSubSpace: (spaceId: string) => void;
  buildRoomMenu: (
    entry: SpaceRoomEntry,
    parentSpaceId: string,
    canEditParent: boolean,
    moveItems: ContextMenuItem[]
  ) => ContextMenuItem[];
  buildSubSpaceMenu: (
    section: SpaceSection,
    canEditParent: boolean,
    moveItems: ContextMenuItem[]
  ) => ContextMenuItem[];
  buildAddMenu: (spaceId: string, spaceName: string) => ContextMenuItem[];
}

function RowMeta({ memberCount, topic }: { memberCount: number; topic: string | null }) {
  if (memberCount === 0 && !topic) return null;
  return (
    <div className={css.roomMeta}>
      {memberCount > 0 && (
        <span className={css.memberCount}>
          <UsersIcon size={12} />
          {memberCount}
        </span>
      )}
      {memberCount > 0 && topic && <span className={css.metaDivider} />}
      {topic && (
        <span dir="auto" className={css.roomTopicText}>
          {topic}
        </span>
      )}
    </div>
  );
}

export const rowLevel = (level: number) => ({ '--row-level': level }) as CSSProperties;

export function Guides({ depth }: { depth: number }) {
  return (
    <span className={treeCss.guides} aria-hidden="true">
      {Array.from({ length: depth }, (_, i) => (
        <span key={i} className={treeCss.guide} />
      ))}
    </span>
  );
}

interface SectionLabelProps {
  title: string;
  isOpen: boolean;
  onToggle: () => void;
}

export function SectionLabel({ title, isOpen, onToggle }: SectionLabelProps) {
  return (
    <div className={css.sectionLabel} data-motion-id={title}>
      <button
        type="button"
        className={css.sectionLabelButton}
        aria-expanded={isOpen}
        onClick={onToggle}
      >
        {title}
        <CaretDownIcon
          size={12}
          weight="bold"
          className={
            isOpen
              ? css.spaceSectionChevron
              : `${css.spaceSectionChevron} ${css.spaceSectionChevronClosed}`
          }
        />
      </button>
    </div>
  );
}

export function AddButton({
  buildMenu,
  tabIndex,
}: {
  buildMenu: () => ContextMenuItem[];
  tabIndex?: number;
}) {
  const { t } = useTranslation();
  const { openContextMenu } = useContextMenu();
  return (
    <IconButton
      tabIndex={tabIndex}
      size="sm"
      tooltip={t('common.add')}
      aria-label={t('common.add')}
      onClick={(e) => openContextMenu(e, buildMenu())}
    >
      <PlusIcon size={16} />
    </IconButton>
  );
}

export function LoadingRoom() {
  return (
    <>
      <div className={css.skeletonRoomAvatar} />
      <div className={css.skeletonRoomInfo}>
        <div className={css.skeletonRoomName} />
        <div className={css.skeletonRoomMeta} />
      </div>
      <div className={css.skeletonRoomBtn} />
    </>
  );
}

export function LoadingRows({ rooms }: { rooms: number }) {
  return (
    <div className={css.spaceLoadingList}>
      <div className={css.skeletonSectionRow}>
        <LoadingRoom />
      </div>
      {Array.from({ length: rooms }, (_, i) => (
        <div key={i} className={css.skeletonRoomRow}>
          <LoadingRoom />
        </div>
      ))}
    </div>
  );
}

interface RoomRowContentProps extends Pick<
  SpaceOverviewActions,
  'joiningRooms' | 'onSelect' | 'onJoin' | 'onKnock'
> {
  entry: SpaceRoomEntry;
  buildMenu: () => ContextMenuItem[];
  tabIndex?: number;
}

export function RoomRowContent({
  entry,
  joiningRooms,
  onSelect,
  onJoin,
  onKnock,
  buildMenu,
  tabIndex,
}: RoomRowContentProps) {
  const { t } = useTranslation();
  const { openContextMenu } = useContextMenu();
  const client = getMatrixClientOrNull();
  const isBusy = joiningRooms.has(entry.roomId);

  return (
    <>
      <span className={css.badgedAvatar}>
        <Avatar
          name={entry.name}
          id={entry.roomId}
          mxcUrl={entry.avatarMxc}
          client={client ?? undefined}
          size="sm"
        />
        <span className={css.typeBadge}>
          {isVoiceRoom(entry.room) ? (
            <SpeakerHighIcon size={10} weight="fill" />
          ) : (
            <HashStraightIcon size={10} weight="bold" />
          )}
        </span>
      </span>

      <div className={css.roomInfo}>
        <div className={css.roomName}>
          {entry.name}
          {entry.isSuggested && (
            <Tooltip content={t('space.suggested')}>
              <span className={css.suggestedBadge}>
                <StarIcon size={16} weight="fill" />
              </span>
            </Tooltip>
          )}
        </div>
        <RowMeta memberCount={entry.memberCount} topic={entry.topic} />
      </div>

      {entry.isKnocking ? (
        <>
          <div className={css.roomRowDivider} data-motion-end />
          <div className={css.roomRowActions} data-motion-end onClick={(e) => e.stopPropagation()}>
            <Button variant="secondary" size="sm" disabled tabIndex={tabIndex}>
              {t('explore.knocking')}
            </Button>
          </div>
        </>
      ) : !entry.isJoined ? (
        <>
          <div className={css.roomRowDivider} data-motion-end />
          <div className={css.roomRowActions} data-motion-end onClick={(e) => e.stopPropagation()}>
            {entry.joinRule === 'knock' ? (
              <Button
                tabIndex={tabIndex}
                variant="secondary"
                size="sm"
                loading={isBusy}
                onClick={() => onKnock(entry.roomId, entry.viaServers)}
              >
                {t('explore.knock')}
              </Button>
            ) : (
              <Button
                tabIndex={tabIndex}
                variant="secondary"
                size="sm"
                loading={isBusy}
                onClick={() => onJoin(entry.roomId, entry.viaServers)}
              >
                {t('common.join')}
              </Button>
            )}
          </div>
        </>
      ) : (
        <div className={css.roomRowActions} data-motion-end onClick={(e) => e.stopPropagation()}>
          <IconButton
            tabIndex={tabIndex}
            size="sm"
            tooltip={t('common.open')}
            aria-label={t('common.open')}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(entry.roomId);
            }}
          >
            <CaretDoubleRightIcon size={16} weight="bold" />
          </IconButton>
          <IconButton
            tabIndex={tabIndex}
            size="sm"
            tooltip={t('common.more')}
            aria-label={t('common.more')}
            onClick={(e) => openContextMenu(e, buildMenu())}
          >
            <DotsThreeVerticalIcon size={16} weight="bold" />
          </IconButton>
        </div>
      )}
    </>
  );
}

interface SpaceRowContentProps extends Pick<
  SpaceOverviewActions,
  'joiningRooms' | 'onJoin' | 'onOpenSubSpace'
> {
  section: SpaceSection;
  isOpen: boolean;
  onToggle: () => void;
  canAdd: boolean;
  buildMenu: () => ContextMenuItem[];
  buildAddMenu: () => ContextMenuItem[];
  tabIndex?: number;
}

export function SpaceRowContent({
  section,
  isOpen,
  onToggle,
  canAdd,
  joiningRooms,
  onJoin,
  onOpenSubSpace,
  buildMenu,
  buildAddMenu,
  tabIndex,
}: SpaceRowContentProps) {
  const { t } = useTranslation();
  const { openContextMenu } = useContextMenu();
  const client = getMatrixClientOrNull();
  const isBusySpace = joiningRooms.has(section.spaceId);

  return (
    <>
      <span className={css.badgedAvatar}>
        <Avatar
          name={section.spaceName}
          id={section.spaceId}
          mxcUrl={section.spaceAvatarMxc}
          client={client ?? undefined}
          size="sm"
          square
        />
        <span className={css.typeBadge}>
          <StackIcon size={10} weight="bold" />
        </span>
      </span>
      <div className={css.spaceSectionTitle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
          <span className={css.spaceSectionName}>{section.spaceName}</span>
          {section.isSuggested && (
            <Tooltip content={t('space.suggested')}>
              <span className={css.suggestedBadge}>
                <StarIcon size={16} weight="fill" />
              </span>
            </Tooltip>
          )}
          <button
            type="button"
            tabIndex={tabIndex}
            className={css.spaceSectionChevronButton}
            aria-expanded={isOpen}
            aria-label={section.spaceName}
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
          >
            <CaretDownIcon
              size={12}
              weight="bold"
              className={
                isOpen
                  ? css.spaceSectionChevron
                  : `${css.spaceSectionChevron} ${css.spaceSectionChevronClosed}`
              }
            />
          </button>
        </div>
        <RowMeta memberCount={section.memberCount} topic={section.topic} />
      </div>
      <div className={css.spaceSectionActions} data-motion-end onClick={(e) => e.stopPropagation()}>
        <IconButton
          tabIndex={tabIndex}
          size="sm"
          tooltip={t('common.open')}
          aria-label={t('common.open')}
          onClick={() => onOpenSubSpace(section.spaceId)}
        >
          <CaretDoubleRightIcon size={16} weight="bold" />
        </IconButton>
        {!section.isJoined && (
          <Button
            tabIndex={tabIndex}
            variant="secondary"
            size="sm"
            loading={isBusySpace}
            onClick={() => onJoin(section.spaceId, section.viaServers)}
          >
            {t('common.join')}
          </Button>
        )}
        {canAdd && section.isJoined && <AddButton buildMenu={buildAddMenu} tabIndex={tabIndex} />}
        {section.isJoined && (
          <IconButton
            tabIndex={tabIndex}
            size="sm"
            tooltip={t('common.more')}
            aria-label={t('common.more')}
            onClick={(e) => openContextMenu(e, buildMenu())}
          >
            <DotsThreeVerticalIcon size={16} weight="bold" />
          </IconButton>
        )}
      </div>
    </>
  );
}

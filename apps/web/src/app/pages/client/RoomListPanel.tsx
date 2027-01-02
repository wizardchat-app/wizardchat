import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CaretDownIcon,
  DotsThreeVerticalIcon,
  HouseIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
  StackIcon,
} from '@phosphor-icons/react';
import { useAtom, useAtomValue, useSetAtom, useStore } from 'jotai';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Tooltip } from '@/app/components/Tooltip';
import { IconButton } from '@/app/components/Button';
import { EmptyState } from '@/app/components/EmptyState';
import {
  currentRoomIdAtom,
  currentSpaceIdAtom,
  sidebarViewAtom,
  createRoomOpenAtom,
  newDmOpenAtom,
  closedNavCategoriesAtom,
  pinnedSubSpacesAtom,
  spaceSettingsRoomIdAtom,
  spaceSettingsHighlightAtom,
  favouriteRoomsAtom,
  closeCoveringPanelAtom,
  openRoomChatAtom,
  roomListWidthAtom,
  ROOM_LIST_WIDTH_DEFAULT,
  ROOM_LIST_WIDTH_MIN,
  ROOM_LIST_WIDTH_MAX,
  settingsHighlightAtom,
  settingsOpenAtom,
  settingsPageAtom,
} from '@/app/store/atoms';
import { useToast } from '@/app/hooks/useToast';
import { anchorFromElement, useContextMenu } from '@/app/hooks/useContextMenu';
import { contextMenuAtom } from '@/app/features/contextMenu/contextMenuAtom';
import { useContextMenuTrigger } from '@/app/hooks/useContextMenuTrigger';
import { useDms, type DmEntry } from '@/app/hooks/useDms';
import { useRooms, useSpaces } from '@/app/features/room';
import { useSpaceHierarchy } from '@/app/features/room/useSpaceHierarchy';
import type { RoomEntry } from '@/app/features/room/useRooms';
import type {
  HierarchyItem,
  HierarchyRoomItem,
  HierarchySpaceItem,
} from '@/app/features/room/useSpaceHierarchy';
import { CallBar } from '@/app/features/calls/CallBar';
import {
  callActionsAtom,
  callUiAtom,
  leavingCallRoomIdAtom,
  pendingCallRoomIdAtom,
} from '@/app/store/atoms/call';
import { computeParticipantsBlockHeight } from '@/app/features/voice/participantSize';
import { useUiDensitySizes } from '@/app/hooks/useUiDensitySync';
import { Avatar } from '@/app/components/Avatar';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import { useRoomActions } from './hooks/useRoomActions';
import {
  mergeHomeAndDmsAtom,
  sendReadReceiptsAtom,
  showSpaceAvatarsAtom,
  sortRoomsByActivityAtom,
  keepSectionsByActivityAtom,
  roomListTreeAtom,
} from '@/app/store/atoms/settings';
import {
  buildSpaceMenu,
  markSpaceAsRead,
  buildHomeMenu,
  buildDmsMenu,
  buildViewOptionsMenu,
} from './spaceContextMenu';
import { RoomListItem, DmListItem } from './RoomListItem';
import { UserPanel } from './UserPanel';
import { isTextFieldTarget } from '@/app/features/keyboardShortcuts/keyEvents';
import { PanelResizer } from '@/app/components/PanelResizer/PanelResizer';
import { SpaceUpgradeNotice } from '@/app/features/space/SpaceUpgradeNotice';
import * as css from './RoomListPanel.css';
import * as itemCss from './ChatListItem.css';
import * as treeCss from './RoomListTree.css';
import {
  saveFavouriteOrder,
  saveHomeOrder,
  sortByActivity,
  sortRunsByActivity,
  sortFavourites,
  applyPendingOrder,
  useFavouriteOrders,
} from '@/app/features/room/roomOrder';
import {
  canSendState,
  childrenOf,
  queryKeys,
  roomsByIdAtom,
  useAllRooms,
  useRoomDetails,
  useRoomSections,
  useRoomSectionOrder,
  useRoomTagNames,
  useSpaceGraph,
} from '@/app/data';
import { getErrorMessage } from '@/util/error';
import {
  RoomReorderProvider,
  SortableHeaderRow,
  SortableRoomRow,
  type ReorderRow,
} from './RoomReorder';
import * as reorderCss from './RoomReorder.css';
import {
  HOME_SPACE,
  getRoomSectionTag,
  ROOMS_ANCHOR,
  PEOPLE_ANCHOR,
  type RoomSection,
} from '@/app/features/room/roomSections';
import { usePrompt } from '@/app/hooks/usePrompt';
import { useConfirm } from '@/app/hooks/useConfirm';
import { isVoiceRoom } from '@/util/matrix';
import { sumUnread, type UnreadState } from '@/util/mentions';

const LIST_OVERSCAN = 5;

const noop = () => {};

const HOME_FAVOURITES_CATEGORY = 'home-favourites';
const HOME_ROOMS_CATEGORY = 'home-rooms';
const HOME_DMS_CATEGORY = 'home-dms';
const HOME_RECENT_CATEGORY = 'home-recent';

type HomeListItem =
  | {
      kind: 'header';
      itemKey: string;
      label: string;
      unread: UnreadState;
      showAdd: boolean;
    }
  | SectionListItem
  | { kind: 'room'; entry: RoomEntry; compact?: boolean }
  | { kind: 'dm'; entry: DmEntry; compact?: boolean };

type HomeRow = { kind: 'room'; entry: RoomEntry } | { kind: 'dm'; entry: DmEntry };

type SpaceListItem =
  | { kind: 'header'; item: HierarchySpaceItem; level?: number }
  | SectionListItem
  | { kind: 'room'; item: HierarchyRoomItem; compact?: boolean; level?: number };

type SectionListItem = {
  kind: 'section';
  key: string;
  section: RoomSection;
  unread: UnreadState;
};

const SECTION_ROWS = 'section';

const nameOf = (row: SpaceListItem) => {
  if (row.kind === 'section') return row.section.name;
  return row.kind === 'room' ? row.item.entry.name : row.item.name;
};

interface RoomListPanelProps {
  onVoiceJoin: (roomId: string) => void;
}

interface SubspaceCategoryHeaderProps {
  item: HierarchySpaceItem;
  isClosed: boolean;
  onToggle: (categoryKey: string) => void;
  onAdd: (e: React.MouseEvent, item: HierarchySpaceItem) => void;
  onMenu?: (e: React.MouseEvent) => void;
  client: ReturnType<typeof getMatrixClientOrNull>;
}

function SubspaceCategoryHeader({
  item,
  isClosed,
  onToggle,
  onAdd,
  onMenu,
  client,
  showAvatar,
}: SubspaceCategoryHeaderProps & { showAvatar: boolean }) {
  const { t } = useTranslation();
  const withAvatar = showAvatar && !item.isRoot;
  return (
    <div
      className={withAvatar ? css.spaceCategoryHeader : css.subspaceCategoryHeader}
      data-has-notif={item.unread.unread ? 'true' : undefined}
      onClick={() => onToggle(item.categoryKey)}
      onContextMenu={onMenu}
    >
      <button
        type="button"
        className={css.subspaceToggle}
        onClick={(e) => {
          e.stopPropagation();
          onToggle(item.categoryKey);
        }}
        aria-expanded={!isClosed}
      >
        {withAvatar && (
          <span className={css.spaceAvatar}>
            <Avatar
              name={item.name}
              id={item.roomId}
              mxcUrl={item.avatarMxc}
              client={client ?? undefined}
              size="sm"
              square
            />
            <span className={itemCss.roomTypeBadge}>
              <StackIcon size={12} weight="bold" />
            </span>
          </span>
        )}
        <span className={css.subspaceName}>{item.isRoot ? 'Rooms' : <bdi>{item.name}</bdi>}</span>
        <CaretDownIcon
          size={12}
          weight="bold"
          className={[css.subspaceChevron, isClosed ? css.subspaceChevronClosed : '']
            .filter(Boolean)
            .join(' ')}
        />
        <span className={css.subspaceSpacer} />
        <UnreadDot unread={item.unread} />
      </button>
      <Tooltip content={t('room.create.title')}>
        <button
          type="button"
          aria-label={t('room.create.title')}
          className={css.subspaceAddButton}
          onClick={(e) => {
            e.stopPropagation();
            onAdd(e, item);
          }}
        >
          <PlusIcon size={12} weight="bold" />
        </button>
      </Tooltip>
      {onMenu && (
        <Tooltip content={t('room.sections.options')}>
          <button
            type="button"
            aria-label={t('room.sections.options')}
            className={css.subspaceAddButton}
            onClick={(e) => {
              e.stopPropagation();
              onMenu(e);
            }}
          >
            <DotsThreeVerticalIcon size={16} weight="bold" />
          </button>
        </Tooltip>
      )}
    </div>
  );
}

function TreeGuides({ level }: { level: number }) {
  return (
    <span className={treeCss.guides} aria-hidden="true">
      {Array.from({ length: level }, (_, i) => (
        <span key={i} className={treeCss.guide} />
      ))}
    </span>
  );
}

function UnreadDot({ unread }: { unread: UnreadState }) {
  if (!unread.unread) return null;
  return (
    <span className={unread.mentions > 0 ? css.subspaceUnreadDotMention : css.subspaceUnreadDot} />
  );
}

function HomeCategoryHeader({
  label,
  isClosed,
  onToggle,
  unread,
  showAdd,
  addLabel,
  onAdd,
  onMenu,
}: {
  label: string;
  isClosed: boolean;
  onToggle: () => void;
  unread?: UnreadState;
  showAdd?: boolean;
  addLabel?: string;
  onAdd?: (e: React.MouseEvent) => void;
  onMenu?: (e: React.MouseEvent) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className={css.subspaceCategoryHeader} onClick={onToggle} onContextMenu={onMenu}>
      <button
        type="button"
        className={css.subspaceToggle}
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        aria-expanded={!isClosed}
      >
        <span className={css.subspaceName}>{label}</span>
        <CaretDownIcon
          size={12}
          weight="bold"
          className={[css.subspaceChevron, isClosed ? css.subspaceChevronClosed : '']
            .filter(Boolean)
            .join(' ')}
        />
        <span className={css.subspaceSpacer} />
        {unread && <UnreadDot unread={unread} />}
      </button>
      {showAdd && onAdd && (
        <Tooltip content={addLabel ?? t('room.create.title')}>
          <button
            type="button"
            aria-label={addLabel ?? t('room.create.title')}
            className={css.subspaceAddButton}
            onClick={(e) => {
              e.stopPropagation();
              onAdd(e);
            }}
          >
            <PlusIcon size={12} weight="bold" />
          </button>
        </Tooltip>
      )}
      {onMenu && (
        <Tooltip content={t('room.sections.options')}>
          <button
            type="button"
            aria-label={t('room.sections.options')}
            className={css.subspaceAddButton}
            onClick={(e) => {
              e.stopPropagation();
              onMenu(e);
            }}
          >
            <DotsThreeVerticalIcon size={16} weight="bold" />
          </button>
        </Tooltip>
      )}
    </div>
  );
}

export function RoomListPanel({ onVoiceJoin }: RoomListPanelProps) {
  const { t } = useTranslation();
  const { roomRow: roomItemHeight, categoryHeader: categoryHeaderHeight } = useUiDensitySizes();
  const [currentRoomId, setCurrentRoomId] = useAtom(currentRoomIdAtom);
  const [currentSpaceId] = useAtom(currentSpaceIdAtom);
  const [sidebarView] = useAtom(sidebarViewAtom);
  const mergeHomeAndDms = useAtomValue(mergeHomeAndDmsAtom);
  const setSettingsPage = useSetAtom(settingsPageAtom);
  const setSettingsHighlight = useSetAtom(settingsHighlightAtom);
  const setSettingsOpen = useSetAtom(settingsOpenAtom);
  const [byActivity, setByActivity] = useAtom(sortRoomsByActivityAtom);
  const [keepSections, setKeepSections] = useAtom(keepSectionsByActivityAtom);
  const flatHome = byActivity && !keepSections;
  const [, setCreateRoomOpen] = useAtom(createRoomOpenAtom);
  const [, setNewDmOpen] = useAtom(newDmOpenAtom);
  const callUi = useAtomValue(callUiAtom);
  const callActions = useAtomValue(callActionsAtom);
  const [closedNavCategoriesArr, setClosedNavCategoriesArr] = useAtom(closedNavCategoriesAtom);
  const favouriteRooms = useAtomValue(favouriteRoomsAtom);
  const navigate = useNavigate();
  const location = useLocation();
  const client = getMatrixClientOrNull();
  const toast = useToast();
  const { openContextMenu, openContextMenuAt } = useContextMenu();
  const roomActions = useRoomActions();
  const [pinnedSubSpacesArr, setPinnedSubSpacesArr] = useAtom(pinnedSubSpacesAtom);
  const pinnedSubSpaces = useMemo(() => new Set(pinnedSubSpacesArr), [pinnedSubSpacesArr]);
  const [, setSpaceSettings] = useAtom(spaceSettingsRoomIdAtom);
  const setSpaceSettingsHighlight = useSetAtom(spaceSettingsHighlightAtom);
  const sendReadReceipts = useAtomValue(sendReadReceiptsAtom);
  const showSpaceAvatars = useAtomValue(showSpaceAvatarsAtom);
  const isTree = useAtomValue(roomListTreeAtom);
  const { spaces } = useSpaces();
  const [roomListWidth, setRoomListWidth] = useAtom(roomListWidthAtom);

  const handleNewSectionRef = useRef<() => Promise<void>>(async () => {});
  const currentSpaceEntry = useMemo(
    () => spaces.find((s) => s.roomId === currentSpaceId) ?? null,
    [spaces, currentSpaceId]
  );

  const allRooms = useAllRooms();
  const spaceGraph = useSpaceGraph();
  const roomsById = useAtomValue(roomsByIdAtom);
  const store = useStore();

  const handleMarkSpaceAsRead = useCallback(
    (spaceId: string) => {
      markSpaceAsRead(client, sendReadReceipts, spaceId, allRooms, spaceGraph);
    },
    [client, sendReadReceipts, allRooms, spaceGraph]
  );

  const onCreateRoom = useCallback(() => {
    setCreateRoomOpen({ open: true, spaceId: null, spaceName: null });
  }, [setCreateRoomOpen]);

  const onNewDm = useCallback(() => {
    setNewDmOpen(true);
  }, [setNewDmOpen]);

  const buildSpaceMenuItems = useCallback(() => {
    if (!currentSpaceEntry) return [];
    return buildSpaceMenu(currentSpaceEntry, {
      t,
      navigate,
      rooms: allRooms,
      graph: spaceGraph,
      roomActions,
      toast,
      pinnedSubSpaces,
      setPinnedSubSpacesArr,
      setSpaceSettings,
      markSpaceAsRead: handleMarkSpaceAsRead,
      onCreateRoom: (spaceId, spaceName) => setCreateRoomOpen({ open: true, spaceId, spaceName }),
      onEditSpaceProfile: (spaceId) => {
        setSpaceSettingsHighlight(t('room.nickname.title'));
        setSpaceSettings(spaceId);
      },
    });
  }, [
    currentSpaceEntry,
    setCreateRoomOpen,
    setSpaceSettingsHighlight,
    t,
    navigate,
    allRooms,
    spaceGraph,
    roomActions,
    toast,
    pinnedSubSpaces,
    setPinnedSubSpacesArr,
    setSpaceSettings,
    handleMarkSpaceAsRead,
  ]);

  const buildHomeMenuItems = useCallback(
    () =>
      buildHomeMenu({
        t,
        client,
        rooms: allRooms,
        graph: spaceGraph,
        sendReadReceipts,
        onCreateRoom,
        includeDms: mergeHomeAndDms,
        onNewDm,
      }),
    [t, client, allRooms, spaceGraph, sendReadReceipts, onCreateRoom, mergeHomeAndDms, onNewDm]
  );

  const buildDmsMenuItems = useCallback(
    () =>
      buildDmsMenu({
        t,
        client,
        rooms: allRooms,
        graph: spaceGraph,
        sendReadReceipts,
        onNewDm,
      }),
    [t, client, allRooms, spaceGraph, sendReadReceipts, onNewDm]
  );

  const handleSubspaceAdd = useCallback(
    (_e: React.MouseEvent, item: HierarchySpaceItem) => {
      setCreateRoomOpen({ open: true, spaceId: item.roomId, spaceName: item.name });
    },
    [setCreateRoomOpen]
  );

  const handleHomeAdd = useCallback(
    (_e: React.MouseEvent) => {
      setCreateRoomOpen({ open: true, spaceId: null, spaceName: null });
    },
    [setCreateRoomOpen]
  );

  const isDmView = sidebarView === 'dms' && !mergeHomeAndDms;
  const isSpaceView = sidebarView === 'space' && !!currentSpaceId;
  const spaceHeader = sidebarView === 'space' && !!currentSpaceEntry;

  const buildTitleMenuItems = useCallback(() => {
    if (spaceHeader) return buildSpaceMenuItems();
    return isDmView ? buildDmsMenuItems() : buildHomeMenuItems();
  }, [spaceHeader, isDmView, buildSpaceMenuItems, buildDmsMenuItems, buildHomeMenuItems]);

  const buildViewOptionsItems = useCallback(
    () =>
      buildViewOptionsMenu({
        t,
        onOpenInterfaceSettings: () => {
          setSettingsPage('appearance');
          setSettingsHighlight(t('settings.appearance.interface'));
          setSettingsOpen(true);
        },
        ...(isDmView
          ? {}
          : {
              sortByActivity: byActivity,
              onSetSortByActivity: setByActivity,
              keepSections,
              onSetKeepSections: setKeepSections,
            }),
        onCreateSection:
          isDmView || flatHome ? undefined : () => void handleNewSectionRef.current(),
      }),
    [
      t,
      setSettingsPage,
      setSettingsHighlight,
      setSettingsOpen,
      isDmView,
      byActivity,
      setByActivity,
      keepSections,
      setKeepSections,
      flatHome,
    ]
  );

  const openMenu = useAtomValue(contextMenuAtom);
  const titleMenuOpen = !!openMenu?.opener?.hasAttribute('data-room-list-title');
  const titleMenuTrigger = useContextMenuTrigger(buildTitleMenuItems);
  const viewOptionsTrigger = useContextMenuTrigger(buildViewOptionsItems);

  const handleTitleMenu = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      const el = e.currentTarget;
      openContextMenuAt(buildTitleMenuItems(), anchorFromElement(el), el);
    },
    [openContextMenuAt, buildTitleMenuItems]
  );

  const handleViewOptions = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      const el = e.currentTarget;
      openContextMenuAt(
        buildViewOptionsItems(),
        { ...anchorFromElement(el), placement: 'bottom-end' },
        el
      );
    },
    [openContextMenuAt, buildViewOptionsItems]
  );

  const closedCategories = useMemo(() => new Set(closedNavCategoriesArr), [closedNavCategoriesArr]);

  const toggleCategory = useCallback(
    (categoryKey: string) => {
      setClosedNavCategoriesArr((prev) => {
        const next = new Set(prev);
        if (next.has(categoryKey)) {
          next.delete(categoryKey);
        } else {
          next.add(categoryKey);
        }
        return Array.from(next);
      });
    },
    [setClosedNavCategoriesArr]
  );

  const { rooms: homeRooms, loading: homeLoading } = useRooms();
  const dms = useDms();

  const hierarchyItems = useSpaceHierarchy(isSpaceView ? currentSpaceId : null, favouriteRooms);

  const spaceFavKey = isSpaceView && currentSpaceId ? `${currentSpaceId}::favourites` : null;
  const favouriteOrdersVersion = useFavouriteOrders();
  const roomTagNames = useRoomTagNames();
  const sections = useRoomSections();
  const sectionOrder = useRoomSectionOrder();
  const [draggingSection, setDraggingSection] = useState(false);
  const roomsHeaderId =
    isSpaceView && currentSpaceId
      ? `hdr:${currentSpaceId}::${currentSpaceId}`
      : `hdr:${HOME_ROOMS_CATEGORY}`;
  const dmsHeaderId = `hdr:${HOME_DMS_CATEGORY}`;
  const [dropGroup, setDropGroup] = useState<string | null>(null);
  const isCollapsed = useCallback(
    (key: string) => draggingSection || closedCategories.has(key),
    [draggingSection, closedCategories]
  );
  const prompt = usePrompt();
  const confirmDialog = useConfirm();
  const sectionContext = isSpaceView && currentSpaceId ? currentSpaceId : HOME_SPACE;

  const sectionError = useCallback(
    (err: unknown) => toast.error(t('common.error', { error: getErrorMessage(err) })),
    [toast, t]
  );

  const handleNewSection = useCallback(async () => {
    if (!client) return;
    const name = (await prompt({ title: t('room.sections.new') }))?.trim();
    if (name) client.createRoomSection(name, sectionContext).catch(sectionError);
  }, [client, prompt, t, sectionContext, sectionError]);
  handleNewSectionRef.current = handleNewSection;

  const visibleAnchorsRef = useRef<string[]>([]);
  const moveItems = useCallback(
    (anchor: string) => {
      const anchors = visibleAnchorsRef.current;
      const index = anchors.indexOf(anchor);
      const move = (direction: -1 | 1) => {
        if (!client) return;
        const next = [...anchors];
        [next[index], next[index + direction]] = [next[index + direction], next[index]];
        client.setRoomSectionOrder(next).catch(sectionError);
      };
      return [
        {
          label: t('common.moveUp'),
          icon: <ArrowUpIcon size={16} />,
          disabled: index <= 0,
          onClick: () => move(-1),
        },
        {
          label: t('common.moveDown'),
          icon: <ArrowDownIcon size={16} />,
          disabled: index === -1 || index >= anchors.length - 1,
          onClick: () => move(1),
        },
      ];
    },
    [client, t, sectionError]
  );

  const openRoomsMenu = useCallback(
    (e: React.MouseEvent) => openContextMenu(e, moveItems(ROOMS_ANCHOR)),
    [openContextMenu, moveItems]
  );

  const openDmsMenu = useCallback(
    (e: React.MouseEvent) => openContextMenu(e, moveItems(PEOPLE_ANCHOR)),
    [openContextMenu, moveItems]
  );

  const openSectionMenu = useCallback(
    (e: React.MouseEvent, section: RoomSection) => {
      if (!client) return;
      openContextMenu(e, [
        {
          label: t('common.rename'),
          icon: <PencilSimpleIcon size={16} />,
          onClick: async () => {
            const name = (
              await prompt({ title: t('room.sections.renameTitle'), defaultValue: section.name })
            )?.trim();
            if (name && name !== section.name) {
              client.renameRoomSection(section.tag, name).catch(sectionError);
            }
          },
        },
        ...moveItems(section.tag),
        { divider: true, label: '', onClick: () => {} },
        {
          label: t('room.sections.delete'),
          icon: <TrashIcon size={16} />,
          danger: true,
          onClick: async () => {
            const ok = await confirmDialog({
              title: t('room.sections.deleteTitle', { name: section.name }),
              message: t('room.sections.deleteMessage'),
              confirmLabel: t('room.sections.delete'),
              danger: true,
            });
            if (ok) client.deleteRoomSection(section.tag).catch(sectionError);
          },
        },
      ]);
    },
    [client, openContextMenu, prompt, confirmDialog, t, sectionError, moveItems]
  );

  const renderSectionHeader = (item: SectionListItem) => (
    <SortableHeaderRow id={`sec:${item.section.tag}`} draggable>
      <HomeCategoryHeader
        label={item.section.name}
        isClosed={isCollapsed(item.key)}
        onToggle={() => toggleCategory(item.key)}
        unread={item.unread}
        showAdd
        onAdd={() =>
          setCreateRoomOpen({
            open: true,
            spaceId: isSpaceView ? currentSpaceId : null,
            spaceName:
              isSpaceView && currentSpaceId
                ? (currentSpaceDetails?.name ?? currentSpaceEntry?.name ?? null)
                : null,
            sectionTag: item.section.tag,
          })
        }
        onMenu={(e) => openSectionMenu(e, item.section)}
      />
    </SortableHeaderRow>
  );

  const groupBySection = useCallback(
    <T,>(roomItems: T[], roomIdOf: (item: T) => string) => {
      const bySection = new Map<string, T[]>(sections.map((sec) => [sec.tag, []]));
      const rest: T[] = [];
      for (const item of roomItems) {
        const tag = getRoomSectionTag(roomTagNames.get(roomIdOf(item)), sections);
        if (tag) bySection.get(tag)!.push(item);
        else rest.push(item);
      }
      const visible = sections.filter(
        (sec) => bySection.get(sec.tag)!.length > 0 || sec.spaceId === sectionContext
      );
      return { bySection, rest, visible };
    },
    [roomTagNames, sections, sectionContext]
  );

  const callRoomId = callUi.roomId;
  const keepWhenClosed = useCallback(
    (roomId: string) => roomId === currentRoomId || roomId === callRoomId,
    [currentRoomId, callRoomId]
  );
  const keepVisible = useCallback(
    (roomId: string) => !draggingSection && keepWhenClosed(roomId),
    [draggingSection, keepWhenClosed]
  );

  const spaceItemsBase = useMemo((): SpaceListItem[] => {
    if (!isSpaceView || !currentSpaceId || !client) return [];
    const favSet = favouriteRooms;

    const favRooms: HierarchyRoomItem[] = [];
    const nonFav: HierarchyItem[] = [];
    const ordered = byActivity
      ? sortRunsByActivity(
          hierarchyItems,
          (i) => (i.kind === 'room' ? i.depth : null),
          (i) => (i.kind === 'room' ? i.entry.room.lastActivity : 0),
          (i) => (i.kind === 'room' ? i.entry.name : i.name)
        )
      : hierarchyItems;
    for (const item of ordered) {
      if (item.kind === 'room' && favSet.has(item.roomId)) favRooms.push(item);
      else nonFav.push(item);
    }
    const grouped = groupBySection(nonFav, (i) => i.roomId);
    const sectioned = new Set([...grouped.bySection.values()].flat().map((i) => i.roomId));
    const rest = nonFav.filter((i) => i.kind !== 'room' || !sectioned.has(i.roomId));

    const sectionBlock = (above: boolean): SpaceListItem[] =>
      grouped.visible
        .filter((sec) => sec.aboveRooms === above)
        .flatMap((sec) => {
          const rooms = grouped.bySection
            .get(sec.tag)!
            .filter((i): i is HierarchyRoomItem => i.kind === 'room');
          const key = `${currentSpaceId}::${sec.tag}`;
          const closed = isCollapsed(key);
          const out: SpaceListItem[] = [
            {
              kind: 'section',
              key,
              section: sec,
              unread: sumUnread(rooms.map((r) => r.entry.unread)),
            },
          ];
          for (const room of rooms) {
            if (closed && !keepVisible(room.roomId)) continue;
            out.push({ kind: 'room', item: room, compact: closed });
          }
          return out;
        });

    const items: SpaceListItem[] = [];
    if (favRooms.length > 0 && spaceFavKey) {
      const favClosed = isCollapsed(spaceFavKey);
      items.push({
        kind: 'header',
        item: {
          kind: 'space',
          roomId: spaceFavKey,
          categoryKey: spaceFavKey,
          name: t('nav.favourites'),
          avatarMxc: null,
          unread: sumUnread(favRooms.map((r) => r.entry.unread)),
          isRoot: false,
          depth: 0,
        },
      });
      const favOrdered = byActivity
        ? sortByActivity(
            favRooms,
            (r) => r.entry.room.lastActivity,
            (r) => r.entry.name
          )
        : sortFavourites(
            favRooms,
            (r) => r.roomId,
            (r) => r.entry.name
          );
      for (const room of favOrdered) {
        if (favClosed && !keepVisible(room.roomId)) continue;
        items.push({ kind: 'room', item: room, compact: favClosed });
      }
    }

    items.push(...sectionBlock(true));

    const filterRoom = (h: HierarchyItem): boolean => {
      if (h.kind !== 'room') return true;
      return keepVisible(h.roomId);
    };

    const collect = (list: HierarchyItem[]): SpaceListItem[] => {
      const out: SpaceListItem[] = [];
      const remaining = [...list];
      while (remaining.length > 0) {
        const head = remaining.shift()!;
        if (head.kind === 'room') {
          out.push({ kind: 'room', item: head });
          continue;
        }
        const depth = head.depth;
        const chunk: HierarchyItem[] = [];
        while (remaining.length > 0 && remaining[0].depth > depth) {
          chunk.push(remaining.shift()!);
        }
        const closed = isCollapsed(head.categoryKey);
        const fullyOpen = !closed;
        if (fullyOpen || head.isRoot || chunk.length > 0) {
          out.push({ kind: 'header', item: head });
          if (fullyOpen) {
            out.push(...collect(chunk));
          } else {
            for (const sub of collect(chunk)) {
              const direct = sub.kind === 'room' && sub.item.depth === head.depth + 1;
              if (direct && !filterRoom(sub.item)) continue;
              out.push(direct ? { ...sub, compact: true } : sub);
            }
          }
        }
      }
      return out;
    };

    const collectTree = (list: HierarchyItem[]): SpaceListItem[] => {
      const out: SpaceListItem[] = [];
      for (let i = 0; i < list.length; i++) {
        const head = list[i];
        const level = Math.max(0, head.depth - 1);
        if (head.kind === 'room') {
          out.push({ kind: 'room', item: head, level });
          continue;
        }
        const closed = isCollapsed(head.categoryKey);
        const next = list.findIndex(
          (h, k) => k > i && (head.isRoot ? h.kind === 'space' : h.depth <= head.depth)
        );
        const inside = list
          .slice(i + 1, next === -1 ? undefined : next)
          .filter((h) => h.kind === 'room');
        const covered = closed ? inside : inside.filter((h) => h.parentSpaceId === head.roomId);
        const unread = sumUnread(covered.map((h) => h.entry.unread));
        out.push({ kind: 'header', item: { ...head, unread }, level });
        if (!closed) continue;
        for (const room of inside) {
          if (!keepVisible(room.roomId)) continue;
          out.push({
            kind: 'room',
            item: room,
            compact: true,
            level: head.isRoot ? level : level + 1,
          });
        }
        i = next === -1 ? list.length : next - 1;
      }
      return out;
    };

    const hasRootRoom = rest.some((i) => i.kind === 'room' && i.parentSpaceId === currentSpaceId);
    const collected = (isTree ? collectTree : collect)(
      hasRootRoom ? rest : rest.filter((i) => i.kind !== 'space' || !i.isRoot)
    );
    const split = collected.findIndex((it) => it.kind === 'header' && !it.item.isRoot);
    const roomsPart = split === -1 ? collected : collected.slice(0, split);
    const subspacePart = split === -1 ? [] : collected.slice(split);
    return items.concat(roomsPart, sectionBlock(false), subspacePart);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the orders live outside React
  }, [
    groupBySection,
    isCollapsed,
    isSpaceView,
    currentSpaceId,
    client,
    favouriteRooms,
    hierarchyItems,
    keepVisible,
    spaceFavKey,
    favouriteOrdersVersion,
    byActivity,
    isTree,
    t,
  ]);

  const spaceVoiceRoomIds = useMemo(
    () =>
      spaceItemsBase
        .filter((i): i is Extract<SpaceListItem, { kind: 'room' }> => i.kind === 'room')
        .filter((i) => i.item.entry.hasVoiceRoom)
        .map((i) => i.item.roomId),
    [spaceItemsBase]
  );
  const homeVoiceRoomIds = useMemo(
    () => homeRooms.filter((r) => r.hasVoiceRoom).map((r) => r.roomId),
    [homeRooms]
  );
  const voiceRoomIds = isSpaceView ? spaceVoiceRoomIds : homeVoiceRoomIds;

  const listedRoomIds = useMemo(() => {
    if (isDmView) return dms.map((d) => d.roomId);
    if (isSpaceView) {
      return spaceItemsBase
        .filter((i): i is Extract<SpaceListItem, { kind: 'room' }> => i.kind === 'room')
        .map((i) => i.item.roomId);
    }
    const ids = homeRooms.map((r) => r.roomId);
    return mergeHomeAndDms ? [...ids, ...dms.map((d) => d.roomId)] : ids;
  }, [isDmView, isSpaceView, spaceItemsBase, dms, homeRooms, mergeHomeAndDms]);

  const pendingCallRoomId = useAtomValue(pendingCallRoomIdAtom);
  const joiningRoomId = pendingCallRoomId ?? (callUi.phase !== 'idle' ? callUi.roomId : null);
  const myUserId = client?.userId() ?? null;
  const [leavingRoomId, setLeavingRoomId] = useAtom(leavingCallRoomIdAtom);
  const leavingStillListed = !!leavingRoomId && !!roomsById.get(leavingRoomId)?.inCall;

  useEffect(() => {
    if (leavingRoomId && !leavingStillListed) setLeavingRoomId(null);
  }, [leavingRoomId, leavingStillListed, setLeavingRoomId]);

  // Our own join and leave show right away, before the membership change syncs
  const callParticipantsByRoom = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const roomId of listedRoomIds) {
      const room = roomsById.get(roomId);
      if (!room) continue;
      let userIds = room.callParticipants;
      if (roomId === leavingRoomId && leavingStillListed) {
        userIds = userIds.filter((userId) => userId !== myUserId);
      }
      if (roomId === joiningRoomId && myUserId && room.isVoice && !userIds.includes(myUserId)) {
        userIds = [...userIds, myUserId];
      }
      if (userIds.length > 0) map.set(roomId, userIds);
    }
    return map;
  }, [listedRoomIds, roomsById, leavingRoomId, leavingStillListed, joiningRoomId, myUserId]);

  const participantCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const roomId of voiceRoomIds) {
      const count = callParticipantsByRoom.get(roomId)?.length ?? 0;
      if (count > 0) map.set(roomId, count);
    }
    return map;
  }, [callParticipantsByRoom, voiceRoomIds]);

  const getRoomEntryHeight = useCallback(
    (entry: RoomEntry, compact?: boolean) => {
      if (!entry.hasVoiceRoom) return roomItemHeight;
      const count = participantCounts.get(entry.roomId) ?? 0;
      return roomItemHeight + computeParticipantsBlockHeight(count, compact);
    },
    [participantCounts, roomItemHeight]
  );

  const homeItemsBase = useMemo((): HomeListItem[] => {
    if (isSpaceView || isDmView || !client) return [];
    const favSet = favouriteRooms;

    if (mergeHomeAndDms) {
      const items: HomeListItem[] = [];
      const rowName = (r: HomeRow) => r.entry.name;
      const joined: HomeRow[] = [
        ...homeRooms.map((entry) => ({ kind: 'room' as const, entry })),
        ...dms.map((entry) => ({ kind: 'dm' as const, entry })),
      ];
      const all = byActivity
        ? sortByActivity(joined, (r) => r.entry.room.lastActivity, rowName)
        : joined;
      const unread = (rows: HomeRow[]) => sumUnread(rows.map((r) => r.entry.unread));
      const pushRows = (key: string, rows: HomeRow[]) => {
        const closed = isCollapsed(key);
        for (const row of rows) {
          if (closed && !keepVisible(row.entry.roomId)) continue;
          items.push({ ...row, compact: closed });
        }
      };
      const pushHeader = (itemKey: string, label: string, rows: HomeRow[], showAdd: boolean) => {
        items.push({ kind: 'header', itemKey, label, showAdd, unread: unread(rows) });
        pushRows(itemKey, rows);
      };

      const favRows = all.filter((r) => favSet.has(r.entry.roomId));
      if (favRows.length > 0) {
        pushHeader(
          HOME_FAVOURITES_CATEGORY,
          t('nav.favourites'),
          byActivity ? favRows : sortFavourites(favRows, (r) => r.entry.roomId, rowName),
          false
        );
      }
      if (flatHome) {
        const recentRows = all.filter((r) => !favSet.has(r.entry.roomId));
        if (recentRows.length > 0) {
          pushHeader(HOME_RECENT_CATEGORY, t('nav.recent'), recentRows, true);
        }
        return items;
      }
      const grouped = groupBySection(
        all.filter((r) => !favSet.has(r.entry.roomId)),
        (r) => r.entry.roomId
      );
      const visible = new Map(grouped.visible.map((sec) => [sec.tag, sec]));
      const order = sectionOrder.length
        ? sectionOrder
        : [PEOPLE_ANCHOR, ...grouped.visible.map((sec) => sec.tag), ROOMS_ANCHOR];
      for (const anchor of order) {
        if (anchor === PEOPLE_ANCHOR) {
          pushHeader(
            HOME_DMS_CATEGORY,
            t('room.dm.directMessages'),
            grouped.rest.filter((r) => r.kind === 'dm'),
            true
          );
        } else if (anchor === ROOMS_ANCHOR) {
          const roomRows = grouped.rest.filter((r) => r.kind === 'room');
          if (roomRows.length > 0) {
            pushHeader(HOME_ROOMS_CATEGORY, t('nav.rooms'), roomRows, true);
          }
        } else {
          const sec = visible.get(anchor);
          if (!sec) continue;
          const rows = grouped.bySection.get(sec.tag)!;
          const key = `${HOME_SPACE}::${sec.tag}`;
          items.push({ kind: 'section', key, section: sec, unread: unread(rows) });
          pushRows(key, rows);
        }
      }
      return items;
    }

    const favEntries: RoomEntry[] = [];
    for (const entry of homeRooms) {
      if (favSet.has(entry.roomId)) {
        favEntries.push(entry);
      }
    }

    const grouped = groupBySection(
      homeRooms.filter((entry) => !favSet.has(entry.roomId)),
      (e) => e.roomId
    );
    const otherEntries = grouped.rest;
    const pushSections = (above: boolean) => {
      for (const sec of grouped.visible.filter((x) => x.aboveRooms === above)) {
        const entries = grouped.bySection.get(sec.tag)!;
        const key = `${HOME_SPACE}::${sec.tag}`;
        const closed = isCollapsed(key);
        items.push({
          kind: 'section',
          key,
          section: sec,
          unread: sumUnread(entries.map((entry) => entry.unread)),
        });
        for (const entry of entries) {
          if (closed && !keepVisible(entry.roomId)) continue;
          items.push({ kind: 'room', entry, compact: closed });
        }
      }
    };

    const items: HomeListItem[] = [];
    const pushSection = (itemKey: string, entries: RoomEntry[]) => {
      if (entries.length === 0) return;
      items.push({
        kind: 'header',
        itemKey,
        label: itemKey === HOME_FAVOURITES_CATEGORY ? t('nav.favourites') : t('nav.rooms'),
        unread: sumUnread(entries.map((entry) => entry.unread)),
        showAdd: itemKey === HOME_ROOMS_CATEGORY,
      });
      const closed = isCollapsed(itemKey);
      for (const entry of entries) {
        if (closed && !keepVisible(entry.roomId)) continue;
        items.push({ kind: 'room', entry, compact: closed });
      }
    };

    pushSection(
      HOME_FAVOURITES_CATEGORY,
      byActivity
        ? favEntries
        : sortFavourites(
            favEntries,
            (e) => e.roomId,
            (e) => e.name
          )
    );
    if (flatHome) {
      pushSection(
        HOME_ROOMS_CATEGORY,
        homeRooms.filter((entry) => !favSet.has(entry.roomId))
      );
      return items;
    }
    pushSections(true);
    pushSection(HOME_ROOMS_CATEGORY, otherEntries);
    pushSections(false);
    return items;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the orders live outside React
  }, [
    groupBySection,
    isCollapsed,
    isSpaceView,
    isDmView,
    client,
    favouriteRooms,
    homeRooms,
    keepVisible,
    favouriteOrdersVersion,
    t,
    mergeHomeAndDms,
    dms,
    sectionOrder,
    byActivity,
    flatHome,
  ]);

  const parentSpaceIds = useMemo(
    () =>
      Array.from(
        new Set(spaceItemsBase.flatMap((it) => (it.kind === 'room' ? [it.item.parentSpaceId] : [])))
      ),
    [spaceItemsBase]
  );
  const parentSpaceSettings = useQueries({
    queries: parentSpaceIds.map((spaceId) => ({
      queryKey: queryKeys.roomSettings(spaceId),
      queryFn: () => client!.roomSettings(spaceId),
      enabled: !!client,
      staleTime: 30_000,
    })),
  });
  const canEditSpace = useMemo(() => {
    const userId = client?.userId() ?? '';
    const allowed = new Set<string>();
    parentSpaceIds.forEach((spaceId, i) => {
      if (canSendState(parentSpaceSettings[i]?.data, userId, 'm.space.child')) allowed.add(spaceId);
    });
    return allowed;
  }, [client, parentSpaceIds, parentSpaceSettings]);

  const spaceReorderRows = useCallback(
    (items: SpaceListItem[]): ReorderRow[] => {
      const rows: ReorderRow[] = [];
      let headerKey: string | null = null;
      let group: string | null = null;
      for (const it of items) {
        if (it.kind === 'header') {
          headerKey = it.item.categoryKey;
          group = headerKey === spaceFavKey ? 'fav' : it.item.isRoot ? 'rooms' : 'subspaces';
          rows.push({
            id: `hdr:${headerKey}`,
            kind: 'header',
            group,
            section: null,
            anchor: it.item.isRoot ? ROOMS_ANCHOR : undefined,
          });
          continue;
        }
        if (it.kind === 'section') {
          headerKey = SECTION_ROWS;
          group = `section:${it.section.tag}`;
          rows.push({
            id: `sec:${it.section.tag}`,
            kind: 'header',
            group,
            section: null,
            anchor: it.section.tag,
          });
          continue;
        }
        if (headerKey === SECTION_ROWS) {
          rows.push({ id: it.item.roomId, kind: 'room', group, section: null });
          continue;
        }
        const isFavourite = headerKey !== null && headerKey === spaceFavKey;
        const closed = headerKey !== null && closedCategories.has(headerKey);
        const allowed = !closed && (isFavourite || canEditSpace.has(it.item.parentSpaceId));
        rows.push({
          id: it.item.roomId,
          kind: 'room',
          group,
          section: allowed ? (isFavourite ? 'fav' : `space:${it.item.parentSpaceId}`) : null,
        });
      }
      return rows;
    },
    [canEditSpace, spaceFavKey, closedCategories]
  );

  const homeReorderRows = useCallback(
    (items: HomeListItem[]): ReorderRow[] => {
      const rows: ReorderRow[] = [];
      let headerKey: string | null = null;
      let group: string | null = null;
      for (const it of items) {
        if (it.kind === 'header') {
          headerKey = it.itemKey;
          group =
            headerKey === HOME_FAVOURITES_CATEGORY
              ? 'fav'
              : headerKey === HOME_DMS_CATEGORY
                ? 'dms'
                : 'rooms';
          rows.push({
            id: `hdr:${headerKey}`,
            kind: 'header',
            group,
            section: null,
            anchor:
              headerKey === HOME_ROOMS_CATEGORY
                ? ROOMS_ANCHOR
                : headerKey === HOME_DMS_CATEGORY
                  ? PEOPLE_ANCHOR
                  : undefined,
          });
          continue;
        }
        const blockedGroup = it.kind === 'dm' ? 'rooms' : 'dms';
        if (it.kind === 'section') {
          headerKey = SECTION_ROWS;
          group = `section:${it.section.tag}`;
          rows.push({
            id: `sec:${it.section.tag}`,
            kind: 'header',
            group,
            section: null,
            anchor: it.section.tag,
          });
          continue;
        }
        if (headerKey === SECTION_ROWS) {
          rows.push({ id: it.entry.roomId, kind: 'room', group, section: null, blockedGroup });
          continue;
        }
        const closed = headerKey !== null && closedCategories.has(headerKey);
        rows.push({
          id: it.entry.roomId,
          kind: 'room',
          group,
          blockedGroup,
          section:
            closed || headerKey === HOME_DMS_CATEGORY
              ? null
              : headerKey === HOME_FAVOURITES_CATEGORY
                ? 'fav'
                : 'home',
        });
      }
      return rows;
    },
    [closedCategories]
  );

  const [pendingOrder, setPendingOrder] = useState<{ section: string; ids: string[] } | null>(null);
  const pendingSectionIds = useCallback(
    (rows: ReorderRow[]) =>
      new Set(
        rows.filter((r) => pendingOrder && r.section === pendingOrder.section).map((r) => r.id)
      ),
    [pendingOrder]
  );
  const spaceItems = useMemo(
    () =>
      applyPendingOrder(
        spaceItemsBase,
        pendingSectionIds(spaceReorderRows(spaceItemsBase)),
        pendingOrder?.ids ?? null,
        (it) => (it.kind === 'room' ? it.item.roomId : null)
      ),
    [spaceItemsBase, spaceReorderRows, pendingOrder, pendingSectionIds]
  );
  const treeDepth = useMemo(
    () => Math.max(1, ...hierarchyItems.map((it) => it.depth - 1)),
    [hierarchyItems]
  );
  const homeItems = useMemo(
    () =>
      applyPendingOrder(
        homeItemsBase,
        pendingSectionIds(homeReorderRows(homeItemsBase)),
        pendingOrder?.ids ?? null,
        (it) => (it.kind === 'room' || it.kind === 'dm' ? it.entry.roomId : null)
      ),
    [homeItemsBase, homeReorderRows, pendingOrder, pendingSectionIds]
  );
  const reorderRows = useMemo(
    () =>
      isSpaceView
        ? spaceReorderRows(spaceItems)
        : !isDmView && !flatHome
          ? homeReorderRows(homeItems)
          : [],
    [isSpaceView, isDmView, flatHome, spaceItems, homeItems, spaceReorderRows, homeReorderRows]
  );
  visibleAnchorsRef.current = reorderRows.reduce<string[]>((list, row) => {
    if (row.kind !== 'header') return list;
    if (row.anchor && !list.includes(row.anchor)) list.push(row.anchor);
    return list;
  }, []);

  useEffect(() => {
    if (!pendingOrder) return;
    const base = isSpaceView ? spaceReorderRows(spaceItemsBase) : homeReorderRows(homeItemsBase);
    const synced = base.filter((r) => r.section === pendingOrder.section).map((r) => r.id);
    if (synced.join('|') === pendingOrder.ids.join('|')) {
      setPendingOrder(null);
      return;
    }
    const timer = setTimeout(() => setPendingOrder(null), 8000);
    return () => clearTimeout(timer);
  }, [pendingOrder, isSpaceView, spaceItemsBase, homeItemsBase, spaceReorderRows, homeReorderRows]);

  const handleReorder = useCallback(
    (section: string, orderedIds: string[], movedId: string) => {
      if (!client) return;
      setPendingOrder({ section, ids: orderedIds });
      setByActivity(false);
      let save: Promise<void>;
      if (section === 'fav') {
        save = saveFavouriteOrder(client, orderedIds);
      } else if (section === 'home') {
        save = saveHomeOrder(client, orderedIds);
      } else {
        const spaceId = section.slice('space:'.length);
        if (childrenOf(spaceGraph, spaceId).length === 0) return;
        save = client.reorderSpaceChildren(spaceId, orderedIds, movedId);
      }
      save.catch((err: unknown) => {
        setPendingOrder(null);
        toast.error(t('common.error', { error: getErrorMessage(err) }));
      });
    },
    [client, spaceGraph, toast, t, setByActivity]
  );

  const handleMoveRoom = useCallback(
    (roomId: string, group: string) => {
      if (!client) return;
      let save: Promise<unknown>;
      if (group === 'fav') {
        save = client.setRoomSection(roomId, null).then(() => client.setFavourite(roomId, true));
      } else if (group === 'rooms' || group === 'subspaces' || group === 'dms') {
        save = client.setRoomSection(roomId, null);
      } else if (group.startsWith('section:')) {
        save = client.setRoomSection(roomId, group.slice('section:'.length));
      } else {
        return;
      }
      save.catch(sectionError);
    },
    [client, sectionError]
  );

  const handleReorderSections = useCallback(
    (anchors: string[]) => {
      if (client) client.setRoomSectionOrder(anchors).catch(sectionError);
    },
    [client, sectionError]
  );

  const renderDropBlock = (virtualizer: {
    measurementsCache: { start: number; end: number }[];
  }) => {
    if (!dropGroup) return null;
    const first = reorderRows.findIndex((r) => r.group === dropGroup);
    const last =
      reorderRows.length - 1 - [...reorderRows].reverse().findIndex((r) => r.group === dropGroup);
    const top = virtualizer.measurementsCache[first]?.start;
    const bottom = virtualizer.measurementsCache[last]?.end;
    if (first === -1 || top === undefined || bottom === undefined) return null;
    return <div className={reorderCss.dropBlock} style={{ top, height: bottom - top }} />;
  };

  const renderReorderOverlay = (roomId: string) => {
    if (roomId === roomsHeaderId) {
      return <HomeCategoryHeader label={t('nav.rooms')} isClosed={false} onToggle={noop} />;
    }
    if (roomId === dmsHeaderId) {
      return (
        <HomeCategoryHeader label={t('room.dm.directMessages')} isClosed={false} onToggle={noop} />
      );
    }
    const dmRow = !isSpaceView
      ? homeItems.find(
          (it): it is Extract<HomeListItem, { kind: 'dm' }> =>
            it.kind === 'dm' && it.entry.roomId === roomId
        )
      : undefined;
    if (dmRow) {
      return (
        <DmListItem
          entry={dmRow.entry}
          isActive={currentRoomId === roomId}
          hasActiveCall={callParticipantsByRoom.has(roomId)}
          isInCall={callUi.roomId === roomId}
          onSelect={noop}
        />
      );
    }
    if (roomId.startsWith('sec:')) {
      const tag = roomId.slice('sec:'.length);
      const name = sections.find((sec) => sec.tag === tag)?.name ?? '';
      return <HomeCategoryHeader label={name} isClosed={false} onToggle={noop} />;
    }
    const entry = isSpaceView
      ? spaceItems.find(
          (it): it is Extract<SpaceListItem, { kind: 'room' }> =>
            it.kind === 'room' && it.item.roomId === roomId
        )?.item.entry
      : homeItems.find(
          (it): it is Extract<HomeListItem, { kind: 'room' }> =>
            it.kind === 'room' && it.entry.roomId === roomId
        )?.entry;
    if (!entry) return null;
    return (
      <RoomListItem
        entry={entry}
        isActive={currentRoomId === roomId}
        hasActiveCall={callParticipantsByRoom.has(roomId) && !entry.hasVoiceRoom}
        isInCall={callUi.roomId === roomId}
        voiceMembers={callParticipantsByRoom.get(roomId)}
        onSelect={noop}
        onOpenChat={noop}
        onOpenChatOnly={noop}
      />
    );
  };

  const currentSpaceDetails = useRoomDetails(isSpaceView ? currentSpaceId : null);

  const roomListRef = useRef<HTMLDivElement>(null);
  const bottomDockRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = bottomDockRef.current;
    if (!el) return;
    const root = document.documentElement;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const margin = parseFloat(style.marginTop) + parseFloat(style.marginBottom);
      root.style.setProperty('--bottom-dock-inset', `${Math.ceil(rect.height + margin + 8)}px`);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty('--bottom-dock-inset');
    };
  }, []);

  const spaceVirtualizer = useVirtualizer({
    count: spaceItems.length,
    getScrollElement: () => roomListRef.current,
    estimateSize: (index) => {
      const item = spaceItems[index];
      if (
        showSpaceAvatars &&
        item.kind === 'header' &&
        !item.item.isRoot &&
        item.item.categoryKey !== spaceFavKey
      ) {
        return roomItemHeight;
      }
      if (item.kind !== 'room') return categoryHeaderHeight;
      return getRoomEntryHeight(item.item.entry, item.compact);
    },
    getItemKey: (index) => {
      const item = spaceItems[index];
      if (item.kind === 'section') return `section-${item.key}`;
      return item.kind === 'header'
        ? `header-${item.item.categoryKey}`
        : `room-${item.item.roomId}`;
    },
    overscan: LIST_OVERSCAN,
    enabled: isSpaceView,
  });

  const homeVirtualizer = useVirtualizer({
    count: homeItems.length,
    getScrollElement: () => roomListRef.current,
    estimateSize: (index) => {
      const item = homeItems[index];
      if (item.kind === 'room') return getRoomEntryHeight(item.entry, item.compact);
      return item.kind === 'dm' ? roomItemHeight : categoryHeaderHeight;
    },
    getItemKey: (index) => {
      const item = homeItems[index];
      if (item.kind === 'section') return `section-${item.key}`;
      return item.kind === 'header' ? `header-${item.itemKey}` : item.entry.roomId;
    },
    overscan: LIST_OVERSCAN,
    enabled: !isDmView && !isSpaceView,
  });

  const dmVirtualizer = useVirtualizer({
    count: dms.length,
    getScrollElement: () => roomListRef.current,
    estimateSize: () => roomItemHeight,
    overscan: LIST_OVERSCAN,
    enabled: isDmView,
  });

  useEffect(() => {
    spaceVirtualizer.measure();
    homeVirtualizer.measure();
    dmVirtualizer.measure();
  }, [roomItemHeight, categoryHeaderHeight, spaceVirtualizer, homeVirtualizer, dmVirtualizer]);

  useEffect(() => {
    if (isSpaceView) spaceVirtualizer.measure();
  }, [participantCounts, spaceItems, showSpaceAvatars, spaceVirtualizer, isSpaceView]);

  useEffect(() => {
    if (isSpaceView && roomListRef.current) {
      roomListRef.current.scrollTop = 0;
    }
  }, [currentSpaceId, isSpaceView]);

  useEffect(() => {
    if (!isSpaceView && !isDmView) homeVirtualizer.measure();
  }, [participantCounts, homeItems, homeVirtualizer, isSpaceView, isDmView]);

  const closeCoveringPanel = useSetAtom(closeCoveringPanelAtom);

  const selectRoom = useCallback(
    (roomId: string, isDm = false) => {
      const room = store.get(roomsByIdAtom).get(roomId);
      const navigateToRoom = () => {
        closeCoveringPanel();
        setCurrentRoomId(roomId);
        navigate(`/${isDm ? 'dm' : 'r'}/${encodeURIComponent(roomId)}`, {
          state: { sidebarView, currentSpaceId },
        });
      };
      const isVoice = !isDm && !!room && isVoiceRoom(room);
      if (isVoice) {
        if (callUi.roomId === roomId) {
          navigateToRoom();
          callActions?.setPresentation('room');
          return;
        }
        onVoiceJoin(roomId);
        return;
      }
      navigateToRoom();
    },
    [
      closeCoveringPanel,
      setCurrentRoomId,
      navigate,
      sidebarView,
      currentSpaceId,
      store,
      callUi.roomId,
      callActions,
      onVoiceJoin,
    ]
  );

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      if (isTextFieldTarget(e)) return;
      let ids: string[];
      let dmIds = new Set<string>();
      let virtualizer: { scrollToIndex: (index: number, opts?: { align?: 'auto' }) => void };
      if (isDmView) {
        ids = dms.map((d) => d.roomId);
        virtualizer = dmVirtualizer;
      } else if (isSpaceView) {
        ids = spaceItems.map((it) => (it.kind === 'room' ? it.item.roomId : ''));
        virtualizer = spaceVirtualizer;
      } else {
        ids = homeItems.map((it) =>
          it.kind === 'room' || it.kind === 'dm' ? it.entry.roomId : ''
        );
        dmIds = new Set(homeItems.flatMap((it) => (it.kind === 'dm' ? [it.entry.roomId] : [])));
        virtualizer = homeVirtualizer;
      }
      const roomIndexes = ids.flatMap((id, index) => (id ? [index] : []));
      if (roomIndexes.length === 0) return;
      e.preventDefault();
      const down = e.key === 'ArrowDown';
      const current = roomIndexes.findIndex((index) => ids[index] === currentRoomId);
      const nextPos =
        current === -1
          ? down
            ? 0
            : roomIndexes.length - 1
          : (current + (down ? 1 : -1) + roomIndexes.length) % roomIndexes.length;
      const index = roomIndexes[nextPos];
      const roomId = ids[index];
      setCurrentRoomId(roomId);
      navigate(`/${isDmView || dmIds.has(roomId) ? 'dm' : 'r'}/${encodeURIComponent(roomId)}`, {
        state: { sidebarView, currentSpaceId },
      });
      virtualizer.scrollToIndex(index, { align: 'auto' });
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [
    isDmView,
    isSpaceView,
    dms,
    spaceItems,
    homeItems,
    dmVirtualizer,
    spaceVirtualizer,
    homeVirtualizer,
    currentRoomId,
    setCurrentRoomId,
    navigate,
    sidebarView,
    currentSpaceId,
  ]);

  const openRoomChat = useSetAtom(openRoomChatAtom);

  const openChatOnly = useCallback(
    (roomId: string) => {
      setCurrentRoomId(roomId);
      navigate(`/r/${encodeURIComponent(roomId)}`, {
        state: { sidebarView, currentSpaceId },
      });
      openRoomChat(roomId);
    },
    [setCurrentRoomId, navigate, sidebarView, currentSpaceId, openRoomChat]
  );

  const openVoiceChat = useCallback(
    (roomId: string) => {
      setCurrentRoomId(roomId);
      navigate(`/r/${encodeURIComponent(roomId)}`, {
        state: { sidebarView, currentSpaceId },
      });
      if (client && callUi.roomId !== roomId) {
        const room = store.get(roomsByIdAtom).get(roomId);
        if (room && !room.isInvite && isVoiceRoom(room)) onVoiceJoin(roomId);
      }
    },
    [
      setCurrentRoomId,
      navigate,
      sidebarView,
      currentSpaceId,
      client,
      store,
      callUi.roomId,
      onVoiceJoin,
    ]
  );

  const isSpaceContext = sidebarView === 'space' && !!currentSpaceId;
  const headerLabel = isDmView
    ? t('room.dm.directMessages')
    : isSpaceContext
      ? (currentSpaceDetails?.name ?? currentSpaceEntry?.name ?? t('nav.home'))
      : t('nav.home');

  const renderSpaceList = () => {
    if (homeLoading && !spaceItems.some((it) => it.kind === 'room')) return renderSkeletonList();
    return (
      <div ref={roomListRef} className={css.roomList}>
        <RoomReorderProvider
          rows={reorderRows}
          onReorder={handleReorder}
          onMoveRoom={handleMoveRoom}
          onReorderSections={handleReorderSections}
          onActiveChange={(id) =>
            setDraggingSection(!!id && (id.startsWith('sec:') || id === roomsHeaderId))
          }
          onDropGroupChange={setDropGroup}
          renderOverlay={renderReorderOverlay}
        >
          <div
            className={isTree ? treeCss.container : undefined}
            style={
              {
                height: spaceVirtualizer.getTotalSize(),
                position: 'relative',
                '--tree-depth': treeDepth,
              } as CSSProperties
            }
          >
            {renderDropBlock(spaceVirtualizer)}
            {spaceVirtualizer.getVirtualItems().map((virtualRow) => {
              const item = spaceItems[virtualRow.index];
              const level = (item.kind !== 'section' && item.level) || 0;
              return (
                <div
                  key={virtualRow.key}
                  className={
                    level > 0
                      ? item.kind === 'room'
                        ? treeCss.roomRow
                        : treeCss.spaceRow
                      : undefined
                  }
                  title={level > 0 ? nameOf(item) : undefined}
                  style={
                    {
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      boxSizing: 'border-box',
                      height: `${virtualRow.size}px`,
                      transform: `translateY(${virtualRow.start}px)`,
                      '--tree-level': level,
                    } as CSSProperties
                  }
                >
                  {level > 0 && <TreeGuides level={level} />}
                  {item.kind === 'section' ? (
                    renderSectionHeader(item)
                  ) : item.kind === 'header' ? (
                    <SortableHeaderRow
                      id={`hdr:${item.item.categoryKey}`}
                      draggable={item.item.isRoot}
                    >
                      {spaceFavKey && item.item.categoryKey === spaceFavKey ? (
                        <HomeCategoryHeader
                          label={item.item.name}
                          isClosed={isCollapsed(spaceFavKey)}
                          onToggle={() => toggleCategory(spaceFavKey)}
                          unread={item.item.unread}
                        />
                      ) : (
                        <SubspaceCategoryHeader
                          item={item.item}
                          isClosed={isCollapsed(item.item.categoryKey)}
                          onToggle={toggleCategory}
                          onAdd={handleSubspaceAdd}
                          onMenu={item.item.isRoot ? openRoomsMenu : undefined}
                          client={client}
                          showAvatar={showSpaceAvatars}
                        />
                      )}
                    </SortableHeaderRow>
                  ) : (
                    <SortableRoomRow roomId={item.item.roomId} disabled={false}>
                      <RoomListItem
                        entry={item.item.entry}
                        isActive={currentRoomId === item.item.roomId}
                        hasActiveCall={
                          callParticipantsByRoom.has(item.item.roomId) &&
                          !item.item.entry.hasVoiceRoom
                        }
                        isInCall={callUi.roomId === item.item.roomId}
                        voiceMembers={callParticipantsByRoom.get(item.item.roomId)}
                        compactVoice={item.compact}
                        onSelect={selectRoom}
                        onOpenChat={openVoiceChat}
                        onOpenChatOnly={openChatOnly}
                      />
                    </SortableRoomRow>
                  )}
                </div>
              );
            })}
          </div>
        </RoomReorderProvider>
      </div>
    );
  };

  const renderSkeletonList = () => (
    <div ref={roomListRef} className={css.roomList}>
      <div className={css.skeletonList}>
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className={css.skeletonRow}>
            <div className={css.skeletonAvatar} />
            <div className={css.skeletonLines}>
              <div className={css.skeletonLine} />
              <div className={css.skeletonLineShort} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  const renderHomeList = () => {
    if (homeLoading && homeRooms.length === 0) return renderSkeletonList();
    return (
      <div ref={roomListRef} className={css.roomList}>
        <RoomReorderProvider
          rows={reorderRows}
          onReorder={handleReorder}
          onMoveRoom={handleMoveRoom}
          onReorderSections={handleReorderSections}
          onActiveChange={(id) =>
            setDraggingSection(
              !!id && (id.startsWith('sec:') || id === roomsHeaderId || id === dmsHeaderId)
            )
          }
          onDropGroupChange={setDropGroup}
          renderOverlay={renderReorderOverlay}
        >
          <div style={{ height: homeVirtualizer.getTotalSize(), position: 'relative' }}>
            {renderDropBlock(homeVirtualizer)}
            {homeVirtualizer.getVirtualItems().map((virtualRow) => {
              const item = homeItems[virtualRow.index];
              return (
                <div
                  key={virtualRow.key}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${virtualRow.size}px`,
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                >
                  {item.kind === 'section' ? (
                    renderSectionHeader(item)
                  ) : item.kind === 'header' ? (
                    <SortableHeaderRow
                      id={`hdr:${item.itemKey}`}
                      draggable={
                        !flatHome &&
                        (item.itemKey === HOME_ROOMS_CATEGORY || item.itemKey === HOME_DMS_CATEGORY)
                      }
                    >
                      <HomeCategoryHeader
                        label={item.label}
                        isClosed={isCollapsed(item.itemKey)}
                        onToggle={() => toggleCategory(item.itemKey)}
                        unread={item.unread}
                        showAdd={item.showAdd}
                        addLabel={
                          item.itemKey === HOME_DMS_CATEGORY ? t('room.dm.newDm') : undefined
                        }
                        onAdd={item.itemKey === HOME_DMS_CATEGORY ? onNewDm : handleHomeAdd}
                        onMenu={
                          item.itemKey === HOME_ROOMS_CATEGORY
                            ? openRoomsMenu
                            : item.itemKey === HOME_DMS_CATEGORY
                              ? openDmsMenu
                              : undefined
                        }
                      />
                    </SortableHeaderRow>
                  ) : item.kind === 'dm' ? (
                    <SortableRoomRow roomId={item.entry.roomId} disabled={flatHome}>
                      <DmListItem
                        entry={item.entry}
                        isActive={currentRoomId === item.entry.roomId}
                        hasActiveCall={callParticipantsByRoom.has(item.entry.roomId)}
                        isInCall={callUi.roomId === item.entry.roomId}
                        organize
                        onSelect={selectRoom}
                      />
                    </SortableRoomRow>
                  ) : (
                    <SortableRoomRow roomId={item.entry.roomId} disabled={flatHome}>
                      <RoomListItem
                        entry={item.entry}
                        isActive={currentRoomId === item.entry.roomId}
                        hasActiveCall={
                          callParticipantsByRoom.has(item.entry.roomId) && !item.entry.hasVoiceRoom
                        }
                        isInCall={callUi.roomId === item.entry.roomId}
                        voiceMembers={callParticipantsByRoom.get(item.entry.roomId)}
                        compactVoice={item.compact}
                        onSelect={selectRoom}
                        onOpenChat={openVoiceChat}
                        onOpenChatOnly={openChatOnly}
                      />
                    </SortableRoomRow>
                  )}
                </div>
              );
            })}
          </div>
        </RoomReorderProvider>
      </div>
    );
  };

  const renderDmList = () => {
    if (homeLoading && dms.length === 0) return renderSkeletonList();
    if (dms.length === 0) {
      return (
        <div ref={roomListRef} className={css.roomList}>
          <EmptyState>{t('nav.noDirectMessagesYet')}</EmptyState>
        </div>
      );
    }
    return (
      <div ref={roomListRef} className={css.roomList}>
        <div style={{ height: dmVirtualizer.getTotalSize(), position: 'relative' }}>
          {dmVirtualizer.getVirtualItems().map((virtualRow) => {
            const entry = dms[virtualRow.index];
            return (
              <div
                key={entry.roomId}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: `${virtualRow.size}px`,
                  transform: `translateY(${virtualRow.start}px)`,
                }}
              >
                <DmListItem
                  entry={entry}
                  isActive={currentRoomId === entry.roomId}
                  hasActiveCall={callParticipantsByRoom.has(entry.roomId)}
                  isInCall={callUi.roomId === entry.roomId}
                  onSelect={selectRoom}
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className={css.roomListPanel} style={{ width: `${roomListWidth}px` }}>
      <PanelResizer
        edge="end"
        width={roomListWidth}
        onWidthChange={setRoomListWidth}
        defaultWidth={ROOM_LIST_WIDTH_DEFAULT}
        min={ROOM_LIST_WIDTH_MIN}
        max={ROOM_LIST_WIDTH_MAX}
      />

      <header className={css.roomHeader}>
        <Tooltip content={headerLabel}>
          <button
            type="button"
            data-room-list-title
            className={css.roomHeaderTitle}
            aria-haspopup="menu"
            aria-expanded={titleMenuOpen}
            onClick={handleTitleMenu}
            {...titleMenuTrigger}
          >
            <h2 className={css.roomHeaderLabel}>{headerLabel}</h2>
            <CaretDownIcon size={14} weight="bold" className={css.roomHeaderChevron} />
          </button>
        </Tooltip>
        <div className={css.roomHeaderActions}>
          <IconButton
            size="sm"
            tooltip={t('nav.viewOptions')}
            aria-label={t('nav.viewOptions')}
            aria-haspopup="menu"
            onClick={handleViewOptions}
            {...viewOptionsTrigger}
          >
            <DotsThreeVerticalIcon size={16} weight="bold" />
          </IconButton>
        </div>
      </header>

      {isSpaceView && currentSpaceId && <SpaceUpgradeNotice spaceId={currentSpaceId} />}

      {!isDmView && !isSpaceView && (
        <div className={css.overviewNav}>
          <button
            type="button"
            className={`${itemCss.roomItem} ${css.overviewItem}`}
            data-active={location.pathname === '/'}
            aria-current={location.pathname === '/' ? 'page' : undefined}
            onClick={() => {
              closeCoveringPanel();
              navigate('/', { state: { sidebarView: 'home', currentSpaceId: null } });
            }}
          >
            <span className={itemCss.avatarWrap}>
              <span className={`${itemCss.chatAvatar} ${css.overviewIcon}`}>
                <HouseIcon size={20} weight={location.pathname === '/' ? 'fill' : 'regular'} />
              </span>
            </span>
            <span className={itemCss.chatTextContent}>{t('home.overview')}</span>
          </button>
        </div>
      )}

      {isDmView ? renderDmList() : isSpaceView ? renderSpaceList() : renderHomeList()}

      <div ref={bottomDockRef} className={css.bottomDock}>
        <CallBar />
        <UserPanel />
      </div>
    </div>
  );
}

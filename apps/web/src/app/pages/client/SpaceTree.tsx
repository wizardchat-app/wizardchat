import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { arrayMove } from '@dnd-kit/sortable';
import { ArrowDownIcon, ArrowUpIcon } from '@phosphor-icons/react';
import { useClient, useSpaceGraph } from '@/app/data';
import { Button } from '@/app/components/Button';
import type { ContextMenuItem } from '@/app/features/contextMenu/contextMenuAtom';
import { applyPendingOrder, isValidSpaceOrder } from '@/app/features/room/roomOrder';
import { resolveSpaceChildren } from '@/app/features/space/spaceHierarchy';
import { useCanSendState } from '@/app/hooks/useCanSendState';
import { useContextMenuTrigger } from '@/app/hooks/useContextMenuTrigger';
import { useToast } from '@/app/hooks/useToast';
import {
  useSectionOpen,
  useSpaceTree,
  type SpaceTreeRoomRow,
  type SpaceTreeRow,
  type SpaceTreeSpaceRow,
} from '@/app/features/space/useSpaceTree';
import type { SpaceOverviewView } from '@/app/store/atoms';
import { getErrorMessage } from '@/util/error';
import { RoomReorderProvider, SortableHeaderRow } from './RoomReorder';
import {
  Guides,
  LoadingRoom,
  RoomRowContent,
  SectionLabel,
  SpaceRowContent,
  rowLevel,
  type SpaceOverviewActions,
} from './SpaceOverviewRows';
import * as overviewCss from './SpaceOverview.css';
import * as css from './SpaceTree.css';

const SPACE_CHILD = 'm.space.child';
const PENDING_ORDER_MS = 8000;

const levelOf = (row: SpaceTreeRow) => (row.kind === 'space' ? row.depth : Math.max(1, row.depth));

interface TreeItemProps {
  row: SpaceTreeRow;
  label?: string;
  isActive: boolean;
  onFocus?: () => void;
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
}

function TreeItem({
  row,
  label,
  isActive,
  onFocus,
  onKeyDown,
  motionId,
  className,
  buildMenu,
  onClick,
  children,
}: TreeItemProps & {
  motionId?: string;
  className?: string;
  buildMenu?: () => ContextMenuItem[];
  onClick?: () => void;
  children: ReactNode;
}) {
  const menuTrigger = useContextMenuTrigger(() => buildMenu?.() ?? []);
  return (
    <div
      role="treeitem"
      aria-selected={false}
      aria-level={row.depth + 1}
      aria-posinset={isItemRow(row) ? row.position : undefined}
      aria-setsize={isItemRow(row) ? row.siblings : undefined}
      aria-expanded={row.kind === 'space' ? row.isOpen : undefined}
      aria-label={label}
      data-path={row.path}
      data-motion-id={motionId}
      tabIndex={isActive ? 0 : -1}
      className={[onClick ? css.treeRowClickable : css.treeRow, css.entry, className]
        .filter(Boolean)
        .join(' ')}
      style={rowLevel(levelOf(row))}
      onClick={onClick}
      onContextMenu={isItemRow(row) ? menuTrigger.onContextMenu : undefined}
      onFocus={onFocus}
      onKeyDown={(e) => {
        if (isItemRow(row)) menuTrigger.onKeyDown(e);
        onKeyDown?.(e);
      }}
    >
      <Guides depth={row.depth} />
      {children}
    </div>
  );
}

const isItemRow = (row: SpaceTreeRow): row is ItemRow =>
  row.kind === 'room' || row.kind === 'space';

type ItemRow = SpaceTreeRoomRow | SpaceTreeSpaceRow;
type RowProps<Row extends ItemRow> = TreeItemProps &
  SpaceOverviewActions & { row: Row; buildMoveItems: () => ContextMenuItem[] };

function RoomRow(props: RowProps<SpaceTreeRoomRow>) {
  const { row, isActive, joiningRooms, onSelect, onJoin, onKnock } = props;
  const canEditParent = useCanSendState(row.parentId)(SPACE_CHILD);
  const { entry } = row;
  const buildMenu = () =>
    props.buildRoomMenu(entry, row.parentId, canEditParent, props.buildMoveItems());
  return (
    <TreeItem
      row={row}
      label={entry.name}
      isActive={isActive}
      onFocus={props.onFocus}
      onKeyDown={props.onKeyDown}
      motionId={entry.roomId}
      buildMenu={entry.isJoined ? buildMenu : undefined}
      onClick={entry.isJoined ? () => onSelect(entry.roomId) : undefined}
    >
      <RoomRowContent
        entry={entry}
        joiningRooms={joiningRooms}
        onSelect={onSelect}
        onJoin={onJoin}
        onKnock={onKnock}
        buildMenu={buildMenu}
        tabIndex={isActive ? 0 : -1}
      />
    </TreeItem>
  );
}

function SortableItem({ row, children }: { row: SpaceTreeRow; children: ReactNode }) {
  const canEditParent = useCanSendState(row.parentId)(SPACE_CHILD);
  return (
    <SortableHeaderRow id={row.path} draggable={isItemRow(row) && canEditParent}>
      {children}
    </SortableHeaderRow>
  );
}

function SpaceRow({
  opensOnClick,
  onToggle,
  ...props
}: RowProps<SpaceTreeSpaceRow> & { opensOnClick: boolean; onToggle: () => void }) {
  const { row, isActive, joiningRooms, onJoin, onOpenSubSpace, buildSubSpaceMenu } = props;
  const { section } = row;
  const canEditParent = useCanSendState(row.parentId)(SPACE_CHILD);
  const canAdd = useCanSendState(section.isJoined ? section.spaceId : null)(SPACE_CHILD);
  const buildMenu = () => buildSubSpaceMenu(section, canEditParent, props.buildMoveItems());
  return (
    <TreeItem
      row={row}
      label={section.spaceName}
      isActive={isActive}
      onFocus={props.onFocus}
      onKeyDown={props.onKeyDown}
      motionId={section.spaceId}
      buildMenu={section.isJoined ? buildMenu : undefined}
      onClick={opensOnClick ? () => onOpenSubSpace(section.spaceId) : onToggle}
    >
      <SpaceRowContent
        section={section}
        isOpen={row.isOpen}
        onToggle={onToggle}
        canAdd={canAdd}
        joiningRooms={joiningRooms}
        onJoin={onJoin}
        onOpenSubSpace={onOpenSubSpace}
        buildMenu={buildMenu}
        buildAddMenu={() => props.buildAddMenu(section.spaceId, section.spaceName)}
        tabIndex={isActive ? 0 : -1}
      />
    </TreeItem>
  );
}

const blockAt = (rows: SpaceTreeRow[], start: number) => {
  const end = rows.findIndex((r, i) => i > start && r.depth <= rows[start].depth);
  return rows.slice(start, end === -1 ? undefined : end);
};

function withOrder(rows: SpaceTreeRow[], paths: string[] | null): SpaceTreeRow[] {
  const starts = paths?.map((path) => rows.findIndex((r) => r.path === path)) ?? [];
  if (starts.length === 0 || starts.includes(-1)) return rows;
  const blocks = starts.map((start) => blockAt(rows, start));
  const first = Math.min(...starts);
  const moved = new Set(blocks.flat());
  const rest = rows.slice(first).filter((r) => !moved.has(r));
  return [...rows.slice(0, first), ...blocks.flat(), ...rest];
}

const itemId = (row: ItemRow) => (row.kind === 'room' ? row.entry.roomId : row.section.spaceId);

function usePendingOrder(rows: SpaceTreeRow[]) {
  const [pending, setPending] = useState<string[] | null>(null);
  const paths = new Set(pending);
  const current = rows.filter((r) => paths.has(r.path)).map((r) => r.path);
  const isSettled = !!pending && current.join('|') === pending.join('|');
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setPending(null), isSettled ? 0 : PENDING_ORDER_MS);
    return () => clearTimeout(timer);
  }, [pending, isSettled]);
  return { ordered: withOrder(rows, pending), setPending };
}

interface SpaceTreeProps extends SpaceOverviewActions {
  spaceId: string;
  view: SpaceOverviewView;
}

export function SpaceTree({ spaceId, view, ...actions }: SpaceTreeProps) {
  const { t } = useTranslation();
  const client = useClient();
  const toast = useToast();
  const isList = view === 'list';
  const { looseRows, spaceRows, toggle } = useSpaceTree(spaceId, view, t('common.unknown'));
  const [isRoomsOpen, toggleRooms] = useSectionOpen(spaceId, 'rooms');
  const [isSpacesOpen, toggleSpaces] = useSectionOpen(spaceId, 'spaces');
  const graph = useSpaceGraph();
  const { ordered, setPending } = usePendingOrder([
    ...(isRoomsOpen ? looseRows : []),
    ...(isSpacesOpen ? spaceRows : []),
  ]);
  const [draggedPath, setDraggedPath] = useState<string | null>(null);
  const draggedIndex = ordered.findIndex((r) => r.path === draggedPath);
  const dragged = ordered[draggedIndex];
  const folded = new Set(dragged ? blockAt(ordered, draggedIndex).slice(1) : []);
  const rows = ordered.filter((r) => !folded.has(r));
  const looseCount = isRoomsOpen ? looseRows.length : 0;

  const [focusedPath, setFocusedPath] = useState<string | null>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const activePath = rows.some((r) => r.path === focusedPath) ? focusedPath : rows[0]?.path;

  const focusRow = (row: SpaceTreeRow | undefined) => {
    if (!row) return;
    treeRef.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(row.path)}"]`)?.focus();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>, row: SpaceTreeRow, index: number) => {
    if (e.target !== e.currentTarget || e.defaultPrevented) return;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const isRtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const isOpen = row.kind === 'space' && row.isOpen;
    switch (e.key) {
      case 'ArrowDown':
        focusRow(rows[index + 1]);
        break;
      case 'ArrowUp':
        focusRow(rows[index - 1]);
        break;
      case 'Home':
        focusRow(rows[0]);
        break;
      case 'End':
        focusRow(rows[rows.length - 1]);
        break;
      case isRtl ? 'ArrowLeft' : 'ArrowRight':
        if (isOpen) focusRow(rows[index + 1]);
        else if (row.kind === 'space') toggle(row, true);
        break;
      case isRtl ? 'ArrowRight' : 'ArrowLeft':
        if (isOpen) toggle(row, false);
        else focusRow(rows.slice(0, index).findLast((r) => r.depth < row.depth));
        break;
      case 'Enter':
      case ' ':
        if (row.kind === 'failed') row.retry();
        else e.currentTarget.click();
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  const sectionOf = (row: ItemRow) =>
    isList || row.depth === 0 ? `${row.parentPath}|${row.kind}` : row.parentPath;
  const sectionRows = (section: string) =>
    rows.filter((r): r is ItemRow => isItemRow(r) && sectionOf(r) === section);

  const saves = useRef(Promise.resolve());
  const handleReorder = (section: string, orderedPaths: string[], movedPath: string) => {
    const siblings = new Map(sectionRows(section).map((r) => [r.path, r]));
    const moved = siblings.get(movedPath);
    if (!moved) return;
    setPending(orderedPaths);

    const idOf = (path: string) => itemId(siblings.get(path)!);
    const movedId = idOf(movedPath);
    const others = orderedPaths.filter((path) => path !== movedPath).map(idOf);
    const children = resolveSpaceChildren(moved.parentId, graph, undefined);
    const ids = applyPendingOrder(
      children.map((c) => c.roomId).filter((id) => id !== movedId),
      new Set(others),
      others,
      (id) => id
    );
    const index = orderedPaths.indexOf(movedPath);
    const at = index > 0 ? ids.indexOf(others[index - 1]) + 1 : ids.indexOf(others[0]);
    const neighbours = [ids[at - 1], ids[at]].filter(Boolean);
    const orders = neighbours.map((id) => children.find((c) => c.roomId === id)?.order);
    // The core fetches every order it is given, so name the whole space only when it must
    const hasGap =
      orders.every((order) => isValidSpaceOrder(order) && order.length < 40) &&
      (orders.length < 2 || orders[0]! < orders[1]!);
    ids.splice(at, 0, movedId);
    const named = hasGap ? ids.slice(Math.max(0, at - 1), at + 2) : ids;

    saves.current = saves.current.then(() =>
      client.reorderSpaceChildren(moved.parentId, named, movedId).catch((err: unknown) => {
        setPending(null);
        toast.error(t('common.error', { error: getErrorMessage(err) }));
      })
    );
  };

  const buildMoveItems = (row: ItemRow): ContextMenuItem[] => {
    const section = sectionOf(row);
    const paths = sectionRows(section).map((r) => r.path);
    const index = paths.indexOf(row.path);
    if (paths.length < 2) return [];
    const moveTo = (to: number) => handleReorder(section, arrayMove(paths, index, to), row.path);
    return [
      {
        label: t('common.moveUp'),
        icon: <ArrowUpIcon size={16} />,
        disabled: index === 0,
        onClick: () => moveTo(index - 1),
      },
      {
        label: t('common.moveDown'),
        icon: <ArrowDownIcon size={16} />,
        disabled: index === paths.length - 1,
        onClick: () => moveTo(index + 1),
      },
    ];
  };

  const renderContent = (row: SpaceTreeRow, index: number) => {
    const shared = {
      isActive: row.path === activePath,
      onFocus: () => setFocusedPath(row.path),
      onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => handleKeyDown(e, row, index),
    };
    switch (row.kind) {
      case 'room':
        return (
          <RoomRow row={row} buildMoveItems={() => buildMoveItems(row)} {...shared} {...actions} />
        );
      case 'space':
        return (
          <SpaceRow
            row={row}
            opensOnClick={!isList}
            onToggle={() => toggle(row, !row.isOpen)}
            buildMoveItems={() => buildMoveItems(row)}
            {...shared}
            {...actions}
          />
        );
      case 'loading':
        return (
          <TreeItem
            row={row}
            label={t('common.loading')}
            className={overviewCss.skeletonPulse}
            {...shared}
          >
            <LoadingRoom />
          </TreeItem>
        );
      case 'empty':
        return (
          <TreeItem row={row} {...shared}>
            <span className={css.statusText}>{t('nav.noRooms')}</span>
          </TreeItem>
        );
      case 'failed':
        return (
          <TreeItem row={row} {...shared}>
            <span className={css.statusText}>{t('space.loadFailed')}</span>
            <Button
              variant="secondary"
              size="sm"
              tabIndex={shared.isActive ? 0 : -1}
              onClick={row.retry}
            >
              {t('common.retry')}
            </Button>
          </TreeItem>
        );
    }
  };

  const renderRow = (row: SpaceTreeRow, index: number) => (
    <SortableItem key={row.path} row={row}>
      {renderContent(row, index)}
    </SortableItem>
  );

  const overlayProps = {
    ...actions,
    isActive: false,
    buildMoveItems: () => [],
  };

  return (
    <RoomReorderProvider
      rows={rows.map((r) => ({
        id: r.path,
        kind: 'room',
        group: null,
        section: isItemRow(r) ? sectionOf(r) : null,
        parent: r.depth > 0 ? r.parentPath : undefined,
      }))}
      onReorder={handleReorder}
      onActiveChange={setDraggedPath}
      renderOverlay={(path) => {
        const row = rows.find((r) => r.path === path);
        if (row?.kind === 'room') return <RoomRow row={row} {...overlayProps} />;
        if (row?.kind !== 'space') return null;
        return (
          <SpaceRow
            row={{ ...row, isOpen: false }}
            opensOnClick={false}
            onToggle={() => {}}
            {...overlayProps}
          />
        );
      }}
    >
      <div className={css.treeScroll}>
        <div
          ref={treeRef}
          className={css.tree}
          style={
            {
              '--tree-depth': Math.max(0, ...rows.map((r) => r.depth)),
              '--insert-level': dragged ? levelOf(dragged) : 0,
            } as CSSProperties
          }
        >
          <SectionLabel title={t('nav.rooms')} isOpen={isRoomsOpen} onToggle={toggleRooms} />
          {looseCount > 0 && (
            <div role="tree" aria-label={t('nav.rooms')}>
              {rows.slice(0, looseCount).map(renderRow)}
            </div>
          )}
          {spaceRows.length > 0 && (
            <>
              <SectionLabel title={t('nav.spaces')} isOpen={isSpacesOpen} onToggle={toggleSpaces} />
              {isSpacesOpen && (
                <div role="tree" aria-label={t('nav.spaces')}>
                  {rows.slice(looseCount).map((row, i) => renderRow(row, looseCount + i))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </RoomReorderProvider>
  );
}

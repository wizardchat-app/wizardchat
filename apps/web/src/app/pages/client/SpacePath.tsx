import { useTranslation } from 'react-i18next';
import { DotsThreeIcon } from '@phosphor-icons/react';
import { CaretRightIcon } from '@/app/components/icons/directional';
import { Button, IconButton } from '@/app/components/Button';
import { anchorFromElement, useContextMenu } from '@/app/hooks/useContextMenu';
import { useSpacePath } from '@/app/features/space/spaceHierarchy';
import * as css from './SpaceOverview.css';

const MAX_SHOWN = 4;

interface SpacePathProps {
  spaceId: string;
  name: string;
  openedFrom?: string;
  onOpen: (spaceId: string, rootId: string) => void;
}

export function SpacePath({ spaceId, name, openedFrom, onOpen }: SpacePathProps) {
  const { t } = useTranslation();
  const { openContextMenuAt } = useContextMenu();
  const parents = useSpacePath(spaceId, openedFrom).map((parent) => ({
    id: parent.id,
    name: parent.name ?? t('common.unknown'),
  }));
  if (parents.length === 0) return null;

  const [root, ...rest] = parents;
  const hidden = parents.length >= MAX_SHOWN ? rest.slice(0, -1) : [];
  const open = (id: string) => onOpen(id, root.id);
  const crumb = (parent: { id: string; name: string }) => (
    <li key={parent.id} className={css.pathItem}>
      <Button
        variant="ghost"
        size="sm"
        className={css.pathButton}
        title={parent.name}
        onClick={() => open(parent.id)}
      >
        <bdi className={css.pathLabel}>{parent.name}</bdi>
      </Button>
      <CaretRightIcon size={12} className={css.pathCaret} />
    </li>
  );

  return (
    <nav aria-label={t('space.path')} className={css.path}>
      <ol className={css.pathList}>
        {crumb(root)}
        {hidden.length > 0 && (
          <li className={css.pathMore}>
            <IconButton
              size="sm"
              tooltip={t('common.more')}
              aria-label={t('common.more')}
              aria-haspopup="menu"
              onClick={(e) =>
                openContextMenuAt(
                  hidden.map((parent) => ({
                    label: parent.name,
                    onClick: () => open(parent.id),
                  })),
                  anchorFromElement(e.currentTarget),
                  e.currentTarget
                )
              }
            >
              <DotsThreeIcon size={16} weight="bold" />
            </IconButton>
            <CaretRightIcon size={12} className={css.pathCaret} />
          </li>
        )}
        {rest.slice(hidden.length).map(crumb)}
        <li className={css.pathItem} aria-current="page" title={name}>
          <bdi className={css.pathCurrent}>{name}</bdi>
        </li>
      </ol>
    </nav>
  );
}

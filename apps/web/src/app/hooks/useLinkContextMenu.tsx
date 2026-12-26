import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { LinkSimpleIcon } from '@phosphor-icons/react';
import { ArrowSquareOutIcon } from '@/app/components/icons/directional';
import { isDesktop, isExternal } from '@/bridge/desktop';
import { parseMatrixToUrl } from '@/util/matrixTo';
import { anchorFromMouseEvent, useContextMenu } from './useContextMenu';

export function useLinkContextMenu() {
  const { t } = useTranslation();
  const { openContextMenuAt } = useContextMenu();

  useEffect(() => {
    if (!isDesktop) return;
    const onContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented || !(e.target instanceof Element)) return;
      const link = e.target.closest<HTMLAnchorElement>('a[href]');
      if (!link || link.isContentEditable) return;
      e.preventDefault();
      if (!isExternal(link.href)) return;
      openContextMenuAt(
        [
          {
            label: parseMatrixToUrl(link.href) ? t('common.open') : t('room.widgets.openInBrowser'),
            icon: <ArrowSquareOutIcon size={14} />,
            onClick: () => link.click(),
          },
          {
            label: t('common.copyLink'),
            icon: <LinkSimpleIcon size={14} />,
            onClick: () => void navigator.clipboard.writeText(link.href).catch(() => {}),
          },
        ],
        anchorFromMouseEvent(e, link),
        link
      );
    };
    document.addEventListener('contextmenu', onContextMenu);
    return () => document.removeEventListener('contextmenu', onContextMenu);
  }, [t, openContextMenuAt]);
}

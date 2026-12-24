import type { Icon } from '@phosphor-icons/react';
import { IconButton } from '@/app/components/Button';
import type { ContextMenuItem } from '@/app/features/contextMenu/contextMenuAtom';

export interface ItemAction {
  label: string;
  Icon: Icon;
  onClick: () => void;
}

export function actionMenuItems(actions: ItemAction[]): ContextMenuItem[] {
  return actions.map(({ label, Icon, onClick }) => ({
    label,
    icon: <Icon size={14} />,
    onClick: () => onClick(),
  }));
}

export function ItemActionButtons({ actions }: { actions: ItemAction[] }) {
  return actions.map(({ label, Icon, onClick }) => (
    <IconButton key={label} size="sm" tooltip={label} aria-label={label} onClick={onClick}>
      <Icon size={16} />
    </IconButton>
  ));
}

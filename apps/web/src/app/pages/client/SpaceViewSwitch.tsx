import { useAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { TreeViewIcon } from '@phosphor-icons/react';
import { ListBulletsIcon } from '@/app/components/icons/directional';
import { Tooltip } from '@/app/components/Tooltip';
import { spaceOverviewViewAtom } from '@/app/store/atoms';
import * as css from './SpaceTree.css';

const VIEWS = [
  { view: 'list', label: 'space.viewList', icon: ListBulletsIcon },
  { view: 'tree', label: 'space.viewTree', icon: TreeViewIcon },
] as const;

export function SpaceViewSwitch({ onBeforeSwitch }: { onBeforeSwitch: () => void }) {
  const { t } = useTranslation();
  const [current, setCurrent] = useAtom(spaceOverviewViewAtom);

  return (
    <div className={css.viewSwitch} role="radiogroup" aria-label={t('space.view')}>
      {VIEWS.map(({ view, label, icon: Icon }) => (
        <Tooltip key={view} content={t(label)}>
          <button
            type="button"
            role="radio"
            aria-checked={current === view}
            aria-label={t(label)}
            className={current === view ? css.viewOptionActive : css.viewOption}
            onClick={() => {
              onBeforeSwitch();
              setCurrent(view);
            }}
          >
            <Icon size={16} />
          </button>
        </Tooltip>
      ))}
    </div>
  );
}

import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useAtom } from 'jotai';
import { XIcon } from '@phosphor-icons/react';
import { ArrowLeftIcon } from '@/app/components/icons/directional';
import { Tooltip } from '@/app/components/Tooltip';
import { PanelResizer } from '@/app/components/PanelResizer/PanelResizer';
import {
  threadPanelWidthAtom,
  THREAD_PANEL_WIDTH_MIN,
  THREAD_PANEL_WIDTH_MAX,
  THREAD_PANEL_WIDTH_DEFAULT,
} from '@/app/store/atoms';
import * as css from './SidePanel.css';

export function SidePanelBack({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className={css.sidePanelClose}
      onClick={onBack}
      aria-label={t('common.back')}
    >
      <ArrowLeftIcon size={16} />
    </button>
  );
}

interface SidePanelProps {
  title: string;
  label?: string;
  icon?: ReactNode;
  actions?: ReactNode;
  className?: string;
  onBack?: () => void;
  onClose: () => void;
  children: ReactNode;
}

export function SidePanel({
  title,
  label,
  icon,
  actions,
  className,
  onBack,
  onClose,
  children,
}: SidePanelProps) {
  const { t } = useTranslation();
  const [width, setWidth] = useAtom(threadPanelWidthAtom);

  return (
    <aside
      className={`${css.sidePanel}${className ? ` ${className}` : ''}`}
      aria-label={label ?? title}
      style={{ width: `${width}px` }}
    >
      <PanelResizer
        width={width}
        onWidthChange={setWidth}
        defaultWidth={THREAD_PANEL_WIDTH_DEFAULT}
        min={THREAD_PANEL_WIDTH_MIN}
        max={THREAD_PANEL_WIDTH_MAX}
      />
      <div className={css.sidePanelHeader}>
        {onBack && <SidePanelBack onBack={onBack} />}
        {icon}
        <h2 className={css.sidePanelTitle}>{title}</h2>
        {actions}
        <Tooltip content={t('common.close')}>
          <button
            type="button"
            className={css.sidePanelClose}
            onClick={onClose}
            aria-label={t('common.close')}
          >
            <XIcon size={16} />
          </button>
        </Tooltip>
      </div>
      {children}
    </aside>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { ArrowClockwiseIcon, GearSixIcon, XIcon } from '@phosphor-icons/react';
import { ArrowLeftIcon, ArrowSquareOutIcon } from '@/app/components/icons/directional';
import type { WizardClient } from '@wizardchat/core';
import { Tooltip } from '@/app/components/Tooltip';
import { PanelResizer } from '@/app/components/PanelResizer/PanelResizer';
import { useWidgets } from '@/app/hooks/useWidgets';
import { useUserId } from '@/app/data';
import {
  roomSettingsRoomIdAtom,
  roomSettingsTabAtom,
  sidePanelsCoverAtom,
  widgetsPanelWidthAtom,
  WIDGETS_PANEL_WIDTH_DEFAULT,
  WIDGETS_PANEL_WIDTH_MAX,
  WIDGETS_PANEL_WIDTH_MIN,
} from '@/app/store/atoms';
import * as panelCss from '@/app/pages/client/SidePanel.css';
import { SkeletonRow } from '@/app/features/timeline/SkeletonRow';
import { Spinner } from '@/app/components/Spinner';
import { EmptyState } from '@/app/components/EmptyState';
import { WidgetConsent, hasWidgetConsent } from './WidgetConsent';
import { WidgetFrame } from './WidgetFrame';
import { widgetHost, widgetIcon, widgetLoadUrl } from './widgetKinds';
import * as css from './WidgetsPanel.css';

interface Props {
  client: WizardClient;
  roomId: string;
  className?: string;
  onClose: () => void;
}

export function WidgetsPanel({ client, roomId, className, onClose }: Props) {
  const { t, i18n } = useTranslation();
  const { widgets, loaded } = useWidgets(client, roomId);
  const userId = useUserId();
  const setRoomSettingsId = useSetAtom(roomSettingsRoomIdAtom);
  const setRoomSettingsTab = useSetAtom(roomSettingsTabAtom);
  const [width, setWidth] = useAtom(widgetsPanelWidthAtom);
  const covers = useAtomValue(sidePanelsCoverAtom);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);
  const [consented, setConsented] = useState(0);

  const found = widgets.find((w) => w.stateKey === activeId) ?? null;
  const activeKey = found ? JSON.stringify(found) : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const active = useMemo(() => found, [activeKey]);
  const allowed = useMemo(
    () => !!active && hasWidgetConsent(roomId, active, userId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [active, roomId, userId, consented]
  );

  const manage = () => {
    setRoomSettingsTab('widgets');
    setRoomSettingsId(roomId);
  };

  useEffect(() => {
    if (activeId === null && widgets.length === 1) setActiveId(widgets[0].stateKey);
    if (activeId !== null && widgets.length > 0 && !active) setActiveId(null);
  }, [widgets, activeId, active]);

  useEffect(() => {
    setUrl(null);
    if (!active) return;
    let cancelled = false;
    widgetLoadUrl(client, roomId, active, i18n.language)
      .then((loaded) => !cancelled && setUrl(loaded))
      .catch(() => !cancelled && setUrl(null));
    return () => {
      cancelled = true;
    };
  }, [client, roomId, active, i18n.language]);

  const headerButton = (label: string, icon: React.ReactNode, onClick: () => void) => (
    <Tooltip content={label}>
      <button type="button" className={css.headerAction} onClick={onClick} aria-label={label}>
        {icon}
      </button>
    </Tooltip>
  );

  return (
    <aside
      className={`${panelCss.sidePanel}${className ? ` ${className}` : ''}${covers ? ` ${panelCss.sidePanelExpanded}` : ''}`}
      aria-label={t('room.settings.widgets.title')}
      style={!covers ? { width: `${width}px` } : undefined}
    >
      {!covers && (
        <PanelResizer
          width={width}
          onWidthChange={setWidth}
          defaultWidth={WIDGETS_PANEL_WIDTH_DEFAULT}
          min={WIDGETS_PANEL_WIDTH_MIN}
          max={WIDGETS_PANEL_WIDTH_MAX}
        />
      )}
      <div className={panelCss.sidePanelHeader}>
        {active &&
          widgets.length > 1 &&
          headerButton(t('room.widgets.allWidgets'), <ArrowLeftIcon size={16} />, () =>
            setActiveId(null)
          )}
        <h2 className={panelCss.sidePanelTitle}>
          {active
            ? active.name || t('room.settings.widgets.untitled')
            : t('room.settings.widgets.title')}
        </h2>
        {active && allowed && url && (
          <>
            {headerButton(t('room.widgets.reload'), <ArrowClockwiseIcon size={16} />, () =>
              setReloads((n) => n + 1)
            )}
            {headerButton(t('room.widgets.openInBrowser'), <ArrowSquareOutIcon size={16} />, () =>
              window.open(url, '_blank', 'noopener,noreferrer')
            )}
          </>
        )}
        {headerButton(t('room.widgets.manage'), <GearSixIcon size={16} />, manage)}
        <Tooltip content={t('common.close')}>
          <button
            type="button"
            className={panelCss.sidePanelClose}
            onClick={onClose}
            aria-label={t('common.close')}
          >
            <XIcon size={16} />
          </button>
        </Tooltip>
      </div>

      <div className={css.body}>
        {active && !allowed ? (
          <WidgetConsent
            client={client}
            roomId={roomId}
            widget={active}
            onContinue={() => setConsented((n) => n + 1)}
          />
        ) : active ? (
          !url ? (
            <Spinner centered />
          ) : (
            <>
              <WidgetFrame
                key={`${active.stateKey}:${reloads}`}
                client={client}
                roomId={roomId}
                widget={active}
                url={url}
              />
              <p className={css.blankHint}>{t('room.widgets.blankHint')}</p>
            </>
          )
        ) : (
          <>
            <div className={css.list}>
              {!loaded && (
                <>
                  <SkeletonRow width1="55%" width2="35%" />
                  <SkeletonRow width1="70%" width2="45%" />
                </>
              )}
              {loaded && widgets.length === 0 && (
                <EmptyState>{t('room.settings.widgets.noWidgets')}</EmptyState>
              )}
              {widgets.map((widget) => (
                <button
                  key={widget.stateKey}
                  type="button"
                  className={css.item}
                  onClick={() => setActiveId(widget.stateKey)}
                >
                  <span className={css.itemIcon}>{widgetIcon(widget, 16)}</span>
                  <span className={css.itemText}>
                    <span className={css.itemName}>
                      {widget.name || t('room.settings.widgets.untitled')}
                    </span>
                    <span className={css.itemHost}>{widgetHost(widget)}</span>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </aside>
  );
}

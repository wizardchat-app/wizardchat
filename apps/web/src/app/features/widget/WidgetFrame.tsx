import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ClientWidgetApi,
  EventDirection,
  EventKind,
  Widget,
  WidgetEventCapability,
} from 'matrix-widget-api';
import type { WizardClient } from '@wizardchat/core';
import type { RoomWidget } from '@/app/hooks/useWidgets';
import { Modal } from '@/app/components/Modal';
import { Button } from '@/app/components/Button';
import { Toggle } from '@/app/components/Toggle';
import { Spinner } from '@/app/components/Spinner';
import { WizardWidgetDriver, type PermissionPrompt } from './widgetDriver';
import * as css from './WidgetsPanel.css';

interface Props {
  client: WizardClient;
  roomId: string;
  widget: RoomWidget;
  url: string;
}

type Pending = {
  capabilities: string[];
  resolve: (decision: { approved: string[]; remember: boolean }) => void;
};

function useCapabilityLabel() {
  const { t } = useTranslation();
  return (capability: string) => {
    const [event] = WidgetEventCapability.findEventCapabilities([capability]);
    if (!event) return capability;
    const type = event.keyStr ? `${event.eventType} (${event.keyStr})` : event.eventType;
    if (event.kind === EventKind.State) {
      return event.direction === EventDirection.Send
        ? t('room.widgets.permissions.sendState', { type })
        : t('room.widgets.permissions.readState', { type });
    }
    return t('room.widgets.permissions.sendEvent', { type });
  };
}

export function WidgetFrame({ client, roomId, widget, url }: Props) {
  const { t } = useTranslation();
  const label = useCapabilityLabel();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(true);

  const prompt = useCallback<PermissionPrompt>(
    (capabilities) =>
      new Promise((resolve) => {
        setChosen(new Set(capabilities));
        setRemember(true);
        setPending({ capabilities, resolve });
      }),
    []
  );

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    const userId = client.userId() ?? '';
    const permissionKey = JSON.stringify([userId, roomId, widget.stateKey, widget.url]);
    const driver = new WizardWidgetDriver(client, roomId, permissionKey, prompt);
    const api = new ClientWidgetApi(
      new Widget({
        id: widget.stateKey,
        creatorUserId: widget.creatorUserId || userId,
        type: widget.type,
        url: widget.url,
        name: widget.name,
        data: widget.data,
      }),
      iframe,
      driver
    );
    api.setViewedRoomId(roomId);
    return () => {
      api.stop();
      api.removeAllListeners();
      setPending((current) => {
        current?.resolve({ approved: [], remember: false });
        return null;
      });
    };
  }, [client, roomId, widget, url, prompt]);

  const decide = (approved: string[]) => {
    pending?.resolve({ approved, remember });
    setPending(null);
  };

  return (
    <>
      {loading && (
        <div className={css.frameLoading}>
          <Spinner />
        </div>
      )}
      <iframe
        ref={iframeRef}
        key={url}
        className={css.frame}
        onLoad={() => setLoading(false)}
        src={url}
        title={widget.name || widget.type}
        allow="autoplay; clipboard-read; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
        sandbox="allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-presentation allow-same-origin allow-scripts allow-downloads"
        referrerPolicy="strict-origin-when-cross-origin"
      />
      <Modal
        open={!!pending}
        onClose={() => decide([])}
        title={t('room.widgets.permissions.title', { name: widget.name || widget.type })}
        footer={
          <>
            <Button variant="secondary" onClick={() => decide([])}>
              {t('room.widgets.permissions.deny')}
            </Button>
            <Button variant="primary" onClick={() => decide([...chosen])}>
              {t('room.widgets.permissions.allow')}
            </Button>
          </>
        }
      >
        <p className={css.permissionIntro}>{t('room.widgets.permissions.intro')}</p>
        <ul className={css.permissionList}>
          {pending?.capabilities.map((capability) => (
            <li key={capability} className={css.permissionRow}>
              <span>{label(capability)}</span>
              <Toggle
                size="sm"
                checked={chosen.has(capability)}
                ariaLabel={label(capability)}
                onChange={(on) =>
                  setChosen((prev) => {
                    const next = new Set(prev);
                    if (on) next.add(capability);
                    else next.delete(capability);
                    return next;
                  })
                }
              />
            </li>
          ))}
        </ul>
        <label className={css.permissionRow}>
          <span>{t('room.widgets.permissions.remember')}</span>
          <Toggle size="sm" checked={remember} onChange={setRemember} />
        </label>
      </Modal>
    </>
  );
}

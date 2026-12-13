import { useTranslation } from 'react-i18next';
import type { WizardClient } from '@wizardchat/core';
import type { RoomWidget } from '@/app/hooks/useWidgets';
import { Avatar } from '@/app/components/Avatar';
import { Button } from '@/app/components/Button';
import { useUserProfile } from '@/app/hooks/useUserProfile';
import { STORAGE_KEY_WIDGET_CONSENT } from '@/const/storageKeys';
import { widgetHost } from './widgetKinds';
import * as css from './WidgetsPanel.css';

function consentKey(roomId: string, widget: RoomWidget): string {
  return JSON.stringify([roomId, widget.stateKey, widget.url]);
}

function readConsents(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(STORAGE_KEY_WIDGET_CONSENT) ?? '[]');
    return Array.isArray(list) ? list.filter((k): k is string => typeof k === 'string') : [];
  } catch {
    return [];
  }
}

export function hasWidgetConsent(roomId: string, widget: RoomWidget, userId: string): boolean {
  return widget.creatorUserId === userId || readConsents().includes(consentKey(roomId, widget));
}

function saveConsent(roomId: string, widget: RoomWidget) {
  const key = consentKey(roomId, widget);
  const list = readConsents().filter((k) => k !== key);
  try {
    localStorage.setItem(STORAGE_KEY_WIDGET_CONSENT, JSON.stringify([...list, key]));
  } catch {
    // storage unavailable: ask again next time
  }
}

interface Props {
  client: WizardClient;
  roomId: string;
  widget: RoomWidget;
  onContinue: () => void;
}

export function WidgetConsent({ client, roomId, widget, onContinue }: Props) {
  const { t } = useTranslation();
  const creator = useUserProfile(widget.creatorUserId || null, roomId);

  return (
    <div className={css.consent}>
      <p className={css.consentTitle}>{t('room.widgets.consent.addedBy')}</p>
      {creator && (
        <>
          <Avatar
            name={creator.displayName}
            id={creator.userId}
            mxcUrl={creator.avatarMxc}
            client={client}
            size="lg"
            placeholder="logo"
          />
          <div>
            <p className={css.consentName}>
              <bdi>{creator.displayName}</bdi>
            </p>
            <p className={css.consentUser}>{creator.userId}</p>
          </div>
        </>
      )}
      <p className={css.consentBody}>
        {t('room.widgets.consent.shares', { host: widgetHost(widget) })}
      </p>
      <p className={css.consentBody}>{t('room.widgets.consent.cookies')}</p>
      <Button
        variant="primary"
        onClick={() => {
          saveConsent(roomId, widget);
          onContinue();
        }}
      >
        {t('common.continue')}
      </Button>
    </div>
  );
}

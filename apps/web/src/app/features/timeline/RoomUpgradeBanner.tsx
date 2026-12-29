import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { WizardClient } from '@wizardchat/core';
import { useRoom, useRoomSettings } from '@/app/data';
import { useToast } from '@/app/hooks/useToast';
import { getErrorMessage } from '@/util/error';
import * as css from './Timeline.css';

/** Leads to the room that replaced an upgraded one */
export function RoomUpgradeBanner({ client, roomId }: { client: WizardClient; roomId: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  const { data: settings } = useRoomSettings(roomId);
  const replacementId = settings?.tombstone?.replacementRoom ?? null;
  const replacement = useRoom(replacementId);
  const [joining, setJoining] = useState(false);
  if (!replacementId) return null;

  const open = (id: string) => navigate(`/r/${encodeURIComponent(id)}`);
  const join = async () => {
    setJoining(true);
    try {
      open(await client.joinUpgradedRoom(roomId));
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setJoining(false);
    }
  };
  const joined = !!replacement && !replacement.isInvite;

  return (
    <div className={css.tombstoneBanner}>
      <span className={css.tombstoneBannerText}>{t('timeline.roomUpgraded')}</span>
      <button
        type="button"
        className={css.tombstoneBannerBtn}
        onClick={joined ? () => open(replacementId) : join}
        disabled={joining}
      >
        {joined ? t('timeline.viewNewRoom') : joining ? t('explore.joining') : t('common.join')}
      </button>
    </div>
  );
}

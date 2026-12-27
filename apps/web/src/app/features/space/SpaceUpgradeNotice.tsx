import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAllJoinedSpaces, useClient } from '@/app/data';
import { useToast } from '@/app/hooks/useToast';
import { getErrorMessage } from '@/util/error';
import * as css from '@/app/features/timeline/Timeline.css';

export function SpaceUpgradeNotice({ spaceId }: { spaceId: string }) {
  const { t } = useTranslation();
  const client = useClient();
  const toast = useToast();
  const spaces = useAllJoinedSpaces();
  const [joining, setJoining] = useState(false);

  if (!spaces.find((s) => s.id === spaceId)?.replacedBy) return null;

  const handleJoin = async () => {
    setJoining(true);
    try {
      await client.joinUpgradedRoom(spaceId);
    } catch (err) {
      toast.error(t('common.error', { error: getErrorMessage(err) }));
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className={css.tombstoneBanner}>
      <span className={css.tombstoneBannerText}>{t('space.upgrade.upgraded')}</span>
      <button
        type="button"
        className={css.tombstoneBannerBtn}
        onClick={() => void handleJoin()}
        disabled={joining}
      >
        {joining ? t('explore.joining') : t('common.join')}
      </button>
    </div>
  );
}

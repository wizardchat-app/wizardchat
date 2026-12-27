import { useTranslation } from 'react-i18next';
import { ArrowUpIcon } from '@phosphor-icons/react';
import { useRoomVersionInfo } from '@/app/data';
import { Button } from '@/app/components/Button';
import * as css from '@/app/components/Settings/Settings.css';
import { useUpgradeRoom } from '@/app/hooks/useUpgradeRoom';

export function SpaceVersionSection({ spaceId }: { spaceId: string }) {
  const { t } = useTranslation();
  const { data: version } = useRoomVersionInfo(spaceId);
  const { upgrading, upgrade } = useUpgradeRoom(spaceId, () => undefined);

  if (!version) return null;

  return (
    <>
      <div className={css.divider} />

      <div className={css.section}>
        <h3 className={css.sectionTitle}>{t('space.upgrade.title')}</h3>
        <p className={css.settingNote}>
          {t('room.upgrade.currentVersion', { version: version.current })}
        </p>
        {version.upgradeTo && (
          <Button
            variant="secondary"
            loading={upgrading}
            onClick={() => void upgrade('space', version.upgradeTo ?? undefined)}
          >
            <ArrowUpIcon size={16} className={css.iconBefore} />
            {t('space.upgrade.title')}
          </Button>
        )}
      </div>
    </>
  );
}

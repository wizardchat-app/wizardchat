import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useClient } from '@/app/data';
import { useConfirm } from '@/app/hooks/useConfirm';
import { useToast } from '@/app/hooks/useToast';
import { getErrorMessage } from '@/util/error';

/** Upgrades a room or space after asking and tells what couldn't be moved over */
export function useUpgradeRoom(roomId: string, onDone: (newRoomId: string) => void) {
  const { t } = useTranslation();
  const client = useClient();
  const confirmDialog = useConfirm();
  const toast = useToast();
  const [upgrading, setUpgrading] = useState(false);

  const upgrade = async (kind: 'room' | 'space', version?: string) => {
    const confirmed = await confirmDialog({
      title: t(`${kind}.upgrade.title`),
      message: t(`${kind}.upgrade.confirm`, { version }),
      danger: true,
    });
    if (!confirmed) return;
    setUpgrading(true);
    try {
      const result = await client.upgradeRoom(roomId);
      const { unchanged, notInvited, settingsMissing } = result;
      const missing = [
        unchanged.length > 0 && t(`${kind}.upgrade.unchanged`, { names: unchanged.join(', ') }),
        notInvited > 0 && t('space.upgrade.notInvited', { number: notInvited }),
        settingsMissing && t('space.upgrade.settingsMissing'),
      ].filter(Boolean);
      onDone(result.roomId);
      if (missing.length > 0)
        void confirmDialog({
          title: t(`${kind}.upgrade.incomplete`),
          message: missing.join('\n\n'),
          alert: true,
        });
      else if (kind === 'space') toast.success(t('space.upgrade.done'));
    } catch (err) {
      toast.error(t('common.error', { error: getErrorMessage(err) }));
    } finally {
      setUpgrading(false);
    }
  };

  return { upgrading, upgrade };
}

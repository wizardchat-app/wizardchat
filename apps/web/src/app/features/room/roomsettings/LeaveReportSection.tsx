import { FlagIcon } from '@phosphor-icons/react';
import { useSetAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { Button } from '@/app/components/Button';
import { SignOutIcon } from '@/app/components/icons/directional';
import * as css from '@/app/components/Settings/Settings.css';
import { useClient } from '@/app/data';
import { useToast } from '@/app/hooks/useToast';
import { useRoomActions } from '@/app/pages/client/hooks/useRoomActions';
import { reportMessageAtom } from '@/app/store/atoms';
import { getErrorMessage } from '@/util/error';

interface LeaveReportSectionProps {
  roomId: string;
  name: string;
  kind: 'room' | 'dm' | 'space';
  onLeft: () => void;
}

export function LeaveReportSection({ roomId, name, kind, onLeft }: LeaveReportSectionProps) {
  const { t } = useTranslation();
  const client = useClient();
  const toast = useToast();
  const setReport = useSetAtom(reportMessageAtom);
  const { leaveRoom, leaveSpace } = useRoomActions();
  const isSpace = kind === 'space';

  const leaveLabel = {
    room: t('room.leaveRoom'),
    dm: t('room.dm.leaveDm'),
    space: t('space.leave'),
  }[kind];

  const handleLeave = async () => {
    const left = await (isSpace ? leaveSpace : leaveRoom)(roomId, name);
    if (left) onLeft();
  };

  const handleReport = async () => {
    const reason = await new Promise<string | null>((resolve) => {
      setReport({
        open: true,
        kind: isSpace ? 'space' : 'room',
        roomId,
        eventId: '',
        senderId: '',
        resolve,
      });
    });
    if (reason === null) return;
    try {
      await client.reportRoom(roomId, reason);
      toast.success(isSpace ? t('space.reportSuccess') : t('room.reportRoomSuccess'));
    } catch (err) {
      toast.error(t('common.error', { error: getErrorMessage(err) }));
    }
  };

  return (
    <div className={`${css.section} ${css.actionRow}`}>
      <Button variant="danger" onClick={() => void handleLeave()}>
        <SignOutIcon size={16} className={css.iconBefore} />
        {leaveLabel}
      </Button>
      <Button variant="danger" onClick={() => void handleReport()}>
        <FlagIcon size={16} className={css.iconBefore} />
        {isSpace ? t('space.report') : t('room.reportRoom')}
      </Button>
    </div>
  );
}

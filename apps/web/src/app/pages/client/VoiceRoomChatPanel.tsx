import { useTranslation } from 'react-i18next';
import { HashStraightIcon } from '@phosphor-icons/react';
import type { WizardClient } from '@wizardchat/core';
import { useRoom } from '@/app/data';
import { Timeline } from '@/app/features/timeline';
import { RoomPanelButtons } from '@/app/features/timeline/RoomPanelButtons';
import { isVoiceRoom } from '@/util/matrix';
import { SidePanel } from './SidePanel';
import * as panelCss from './SidePanel.css';
import * as css from './VoiceRoomChatPanel.css';

interface VoiceRoomChatPanelProps {
  client: WizardClient;
  roomId: string;
  className?: string;
  onClose: () => void;
}

export function VoiceRoomChatPanel({
  client,
  roomId,
  className,
  onClose,
}: VoiceRoomChatPanelProps) {
  const { t } = useTranslation();
  const room = useRoom(roomId);

  return (
    <SidePanel
      title={room?.name ?? roomId}
      label={t('room.openChat')}
      icon={<HashStraightIcon size={16} className={css.titleIcon} />}
      actions={
        isVoiceRoom(room) && (
          <RoomPanelButtons roomId={roomId} className={panelCss.sidePanelClose} />
        )
      }
      className={className}
      onClose={onClose}
    >
      <div className={css.panelBody}>
        <Timeline client={client} roomId={roomId} hideHeader />
      </div>
    </SidePanel>
  );
}

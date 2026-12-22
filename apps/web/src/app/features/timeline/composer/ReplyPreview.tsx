import { Trans, useTranslation } from 'react-i18next';
import type { WizardClient as MatrixClient } from '@wizardchat/core';
import { XIcon } from '@phosphor-icons/react';
import { ArrowBendUpLeftIcon } from '@/app/components/icons/directional';
import { Tooltip } from '@/app/components/Tooltip';
import { formatUserId } from '@/util/matrix';
import { useUsernameColor } from '@/app/hooks/useUsernameColor';
import { useMember } from '@/app/data';
import { personaColorId } from '../message/entry';
import { buildReplyContent } from '../message/textContent';
import type { ReplyTarget } from './sendMessageContent';
import * as css from '../Composer.css';

interface ReplyPreviewProps {
  replyTo: ReplyTarget;
  onClear: () => void;
  client: MatrixClient;
  roomId: string;
}

export function ReplyPreview({ replyTo, onClear, roomId }: ReplyPreviewProps) {
  const { t } = useTranslation();
  const colorFor = useUsernameColor(roomId);
  const preview = buildReplyContent(replyTo);
  const senderId = preview?.senderId ?? replyTo.sender;
  const member = useMember(roomId, senderId);
  const displayName =
    replyTo.persona?.displayName ??
    member?.displayName ??
    replyTo.senderName ??
    formatUserId(senderId);
  const body =
    preview?.isUndecryptable || replyTo.content.type === 'unableToDecrypt'
      ? t('timeline.couldNotDecrypt')
      : replyTo.content.type === 'audio' && replyTo.content.media.voice
        ? t('media.voice')
        : (preview?.body ?? '');

  return (
    <div className={css.replyPreview}>
      <ArrowBendUpLeftIcon size={16} className={css.replyIcon} />
      <span className={css.replyText}>
        <Trans
          i18nKey="composer.replyingTo"
          values={{ name: displayName }}
          components={{
            name: (
              <span
                className={css.replyName}
                style={{ color: colorFor(senderId, personaColorId(replyTo.persona, senderId)) }}
              />
            ),
          }}
        />
        {body && <span className={css.replySnippet}>{body.substring(0, 200)}</span>}
      </span>
      <Tooltip content={t('composer.cancelReply')}>
        <button
          type="button"
          className={css.replyCancel}
          onClick={onClear}
          aria-label={t('composer.cancelReply')}
        >
          <XIcon size={16} />
        </button>
      </Tooltip>
    </div>
  );
}

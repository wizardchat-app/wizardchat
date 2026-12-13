import { useCallback } from 'react';
import type { WizardClient as MatrixClient } from '@wizardchat/core';
import { Tooltip } from '@/app/components/Tooltip';
import { useAvatarBlobUrl } from '@/app/components/Avatar/useAvatarBlobUrl';
import { useAtomValue } from 'jotai';
import { WizardMark, avatarColor, avatarLetter } from '@/app/components/Avatar';
import { avatarPlaceholderAtom } from '@/app/store/atoms/settings';
import type { ReceiptUser } from '@/app/hooks/useRoomReceipts';
import * as css from '../Timeline.css';

export function ReceiptAvatar({
  user,
  client,
  onClick,
}: {
  user: ReceiptUser;
  client: MatrixClient;
  onClick?: (el: HTMLElement) => void;
}) {
  const { data: imgSrc, refetch } = useAvatarBlobUrl(user.avatarUrl, client);

  const handleImgError = useCallback(() => {
    refetch();
  }, [refetch]);

  const hat = useAtomValue(avatarPlaceholderAtom) === 'hat';
  const avatarStyle = imgSrc
    ? undefined
    : { backgroundColor: avatarColor(user.userId, user.displayName) };

  const child = imgSrc ? (
    <img
      src={imgSrc}
      alt={user.displayName}
      className={css.readReceiptAvatarImg}
      onError={handleImgError}
    />
  ) : hat ? (
    <WizardMark className={css.readReceiptAvatarMark} />
  ) : (
    avatarLetter(user.displayName)
  );

  if (onClick) {
    return (
      <Tooltip content={user.displayName}>
        <button
          type="button"
          className={[css.readReceiptAvatar, css.readReceiptAvatarBtn].join(' ')}
          style={avatarStyle}
          aria-label={user.displayName}
          aria-haspopup="listbox"
          onClick={(e) => onClick(e.currentTarget)}
        >
          {child}
        </button>
      </Tooltip>
    );
  }

  return (
    <Tooltip content={user.displayName}>
      <div className={css.readReceiptAvatar} style={avatarStyle} aria-label={user.displayName}>
        {child}
      </div>
    </Tooltip>
  );
}

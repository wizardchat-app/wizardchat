import { useState } from 'react';
import { useAtom, useSetAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { MinusIcon, YoutubeLogoIcon } from '@phosphor-icons/react';
import { ArrowSquareOutIcon } from '@/app/components/icons/directional';
import { Tooltip } from '@/app/components/Tooltip';
import {
  expectedPosition,
  watchInviteHiddenAtom,
  watchingVideoIdAtom,
  youtubeConsentAtom,
  youtubeWatchUrl,
  type WatchState,
} from './watchTogether';
import { WatchViewers } from './WatchViewers';
import * as css from './WatchTogether.css';

interface Props {
  state: WatchState;
  startedByName: string;
  compact?: boolean;
}

export function WatchTogetherInvite({ state, startedByName, compact }: Props) {
  const { t } = useTranslation();
  const [consent, setConsent] = useAtom(youtubeConsentAtom);
  const setWatching = useSetAtom(watchingVideoIdAtom);
  const [asking, setAsking] = useState(false);
  const setHidden = useSetAtom(watchInviteHiddenAtom);
  const hide = (
    <Tooltip content={t('call.watchTogether.hide')}>
      <button
        type="button"
        className={css.inviteHide}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          setHidden(true);
        }}
        aria-label={t('call.watchTogether.hide')}
      >
        <MinusIcon size={16} weight="bold" />
      </button>
    </Tooltip>
  );

  const watch = () => {
    if (consent) setWatching(state.videoId);
    else setAsking(true);
  };

  if (asking) {
    return (
      <div className={compact ? css.inviteCompact : css.invite}>
        {!compact && hide}
        <p className={css.inviteTitle}>{t('call.watchTogether.consentTitle')}</p>
        <p className={css.inviteBody}>{t('call.watchTogether.consentBody')}</p>
        <div className={css.inviteActions}>
          <button type="button" className={css.inviteSecondary} onClick={() => setAsking(false)}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className={css.invitePrimary}
            onClick={() => {
              setConsent(true);
              setWatching(state.videoId);
            }}
          >
            {t('call.watchTogether.name')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={compact ? css.inviteCompact : css.invite}>
      {!compact && hide}
      {!compact && (
        <span className={css.playerTop}>
          <WatchViewers />
        </span>
      )}
      <YoutubeLogoIcon size={compact ? 28 : 44} weight="fill" className={css.inviteIcon} />
      {!compact && (
        <p className={css.inviteTitle}>
          {t('call.watchTogether.startedVideo', { name: startedByName })}
        </p>
      )}
      <button type="button" className={css.invitePrimary} onClick={watch}>
        {t('call.watchTogether.name')}
      </button>
      {!compact && (
        <a
          className={css.inviteLink}
          href={youtubeWatchUrl(state.videoId)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => {
            e.currentTarget.href = youtubeWatchUrl(state.videoId, expectedPosition(state));
          }}
        >
          <ArrowSquareOutIcon size={16} />
          {t('call.watchTogether.openOnYouTube')}
        </a>
      )}
    </div>
  );
}

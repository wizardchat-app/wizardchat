import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LogoHover } from '@/app/components/AppLoading';
import { Button } from '@/app/components/Button';
import { isDesktop } from '@/bridge/desktop';
import { GooglePlayBadge } from '@/app/features/getApps/GooglePlayBadge';
import { WithoutGoogleLink } from '@/app/features/getApps/WithoutGoogleLink';
import * as css from './PhoneGate.css';

const IS_PHONE =
  !isDesktop &&
  ((navigator as { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile ??
    /iPhone|iPod|Android.+Mobile/i.test(navigator.userAgent));

const IS_ANDROID = /Android/i.test(navigator.userAgent);

const DOWNLOADS_URL = `${import.meta.env.APP_HOME_URL}/download/#mobile`;

export function PhoneGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  if (!IS_PHONE) return children;

  return (
    <div className={css.page}>
      <div className={css.card}>
        <LogoHover size={72} />
        <h1 className={css.title}>{t('getApps.phone.title')}</h1>
        <p className={css.body}>{t('getApps.phone.body')}</p>
        {IS_ANDROID ? (
          <>
            <GooglePlayBadge height={56} />
            <div className={css.altLinks}>
              <WithoutGoogleLink />
              <a href={DOWNLOADS_URL} className={css.altLink}>
                {t('getApps.phone.allDownloads')}
              </a>
            </div>
          </>
        ) : (
          <Button fullWidth size="lg" onClick={() => window.location.assign(DOWNLOADS_URL)}>
            {t('getApps.phone.getApp')}
          </Button>
        )}
      </div>
    </div>
  );
}

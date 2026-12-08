import { useTranslation } from 'react-i18next';
import { ArrowSquareOutIcon } from '@/app/components/icons/directional';
import { ANDROID_OPTIONS_URL } from './releaseFeed';
import * as css from './WithoutGoogleLink.css';

export function WithoutGoogleLink() {
  const { t } = useTranslation();
  return (
    <p className={css.text}>
      {t('getApps.withoutGoogle')}{' '}
      <a href={ANDROID_OPTIONS_URL} target="_blank" rel="noopener noreferrer" className={css.link}>
        {t('getApps.withoutGoogleLink')}
        <ArrowSquareOutIcon size={13} className={css.icon} />
      </a>
    </p>
  );
}

import { useTranslation } from 'react-i18next';
import * as css from './LiveBadge.css';

export function LiveBadge({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const { t } = useTranslation();
  return <span className={css.sizes[size]}>{t('call.live')}</span>;
}

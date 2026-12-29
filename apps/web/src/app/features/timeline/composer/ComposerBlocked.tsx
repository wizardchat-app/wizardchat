import { useTranslation } from 'react-i18next';
import { ProhibitIcon } from '@phosphor-icons/react';
import * as css from '../Composer.css';

export function ComposerBlocked({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <div className={`${css.composerWrap}${className ? ` ${className}` : ''}`}>
      <div className={css.composerBlocked}>
        <ProhibitIcon size={20} className={css.replyIcon} />
        <span>{t('composer.noPermission')}</span>
      </div>
    </div>
  );
}

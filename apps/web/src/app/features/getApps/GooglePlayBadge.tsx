import { useTranslation } from 'react-i18next';
import { GOOGLE_PLAY_URL } from './releaseFeed';

export function GooglePlayBadge({ height, className }: { height: number; className?: string }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language.startsWith('de') ? 'de' : 'en';
  return (
    <a href={GOOGLE_PLAY_URL} target="_blank" rel="noopener noreferrer" className={className}>
      <img
        src={`/assets/images/google-play-badge-${lang}.png`}
        alt={t('getApps.googlePlay')}
        height={height}
        width={Math.round((height * 478) / 142)}
        style={{ display: 'block' }}
      />
    </a>
  );
}

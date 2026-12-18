import { useEffect } from 'react';
import { useAtom, useSetAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { languageAtom, mirrorRtlAtom, timeFormatAtom, type TimeFormat } from '@/app/store/atoms';
import { applyDocumentDirection } from '@/i18n';
import { ToggleRow } from '@/app/components/Toggle';
import { SUPPORTED_LANGUAGES, languageFlag, languageHint, languageLabel } from '@/i18n/languages';
import { Select } from '@/app/components/Select';
import * as css from '../Settings.css';

export function Language() {
  const { t, i18n } = useTranslation();
  const setLanguage = useSetAtom(languageAtom);
  const [timeFormat, setTimeFormat] = useAtom(timeFormatAtom);
  const [mirrorRtl, setMirrorRtl] = useAtom(mirrorRtlAtom);

  useEffect(() => {
    applyDocumentDirection();
  }, [mirrorRtl]);

  const handleLanguageChange = (lang: string) => {
    i18n.changeLanguage(lang);
    setLanguage(lang);
  };

  return (
    <div>
      <h2 className={css.panelTitle}>{t('settings.language.title')}</h2>

      <div className={css.section}>
        <div className={css.settingRow}>
          <div className={css.settingInfo}>
            <span className={css.settingLabel}>{t('settings.language.languageDisplay')}</span>
          </div>
          <Select
            icon={languageFlag(i18n.language) || undefined}
            aria-label={t('settings.language.languageDisplay')}
            value={i18n.language}
            options={SUPPORTED_LANGUAGES.map((code) => ({
              value: code,
              label: languageLabel(code),
              icon: languageFlag(code) || undefined,
              hint: languageHint(code, i18n.language),
            }))}
            onChange={handleLanguageChange}
          />
        </div>

        <div className={css.settingRow}>
          <div className={css.settingInfo}>
            <span className={css.settingLabel}>{t('settings.language.timeFormat')}</span>
          </div>
          <Select<TimeFormat>
            aria-label={t('settings.language.timeFormat')}
            value={timeFormat}
            options={[
              { value: 'auto', label: t('settings.language.timeFormatAuto') },
              { value: '12h', label: t('settings.language.timeFormat12h') },
              { value: '24h', label: t('settings.language.timeFormat24h') },
            ]}
            onChange={setTimeFormat}
          />
        </div>

        {i18n.dir(i18n.language) === 'rtl' && (
          <ToggleRow
            label={t('settings.language.mirrorRtl')}
            checked={mirrorRtl}
            onChange={setMirrorRtl}
          />
        )}
      </div>
    </div>
  );
}

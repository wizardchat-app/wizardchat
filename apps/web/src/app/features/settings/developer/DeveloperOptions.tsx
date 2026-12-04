import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAtom } from 'jotai';
import { CaretUpIcon, CaretDownIcon, WarningIcon } from '@phosphor-icons/react';
import { developerModeAtom } from '@/app/store/atoms';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import { ToggleRow } from '@/app/components/Toggle';
import { CopyButton } from '@/app/components/Button';
import { HIDDEN_TEXT, RevealButton } from '@/app/components/Secret';
import { AccountDataExplorer } from './AccountDataExplorer';
import * as css from '../Settings.css';

export function DeveloperOptions() {
  const { t } = useTranslation();
  const [devModeEnabled, setDevModeEnabled] = useAtom(developerModeAtom);
  const client = getMatrixClientOrNull();
  const [tokenVisible, setTokenVisible] = useState(false);
  const [tokenExpanded, setTokenExpanded] = useState(false);
  const session = client?.session();
  const [wellKnownUrl, setWellKnownUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    void client
      .wellKnownHomeserverUrl()
      .catch(() => null)
      .then((url) => {
        if (!cancelled) setWellKnownUrl(url);
      });
    return () => {
      cancelled = true;
    };
  }, [client]);

  const token = session?.accessToken ?? '';
  const homeserverUrl = wellKnownUrl ?? session?.homeserverUrl ?? '';

  return (
    <div>
      <h2 className={css.panelTitle}>{t('developer.title')}</h2>

      <div className={css.section}>
        <ToggleRow
          label={t('developer.enable')}
          description={t('developer.enableDescription')}
          checked={devModeEnabled}
          onChange={setDevModeEnabled}
        />
      </div>

      {devModeEnabled && (
        <>
          <div className={css.section}>
            <button
              type="button"
              className={css.accessTokenBtn}
              onClick={() => setTokenExpanded(!tokenExpanded)}
            >
              {tokenExpanded ? <CaretUpIcon size={16} /> : <CaretDownIcon size={16} />}
              {t('developer.accessToken')}
            </button>

            {tokenExpanded && (
              <div className={css.tokenSection}>
                <div className={css.warningBox}>
                  <WarningIcon size={16} />
                  {t('developer.accessTokenWarning')}
                </div>
                <div className={css.tokenRow}>
                  <code className={css.tokenField}>{tokenVisible ? token : HIDDEN_TEXT}</code>
                  <RevealButton
                    shown={tokenVisible}
                    onToggle={() => setTokenVisible(!tokenVisible)}
                  />
                  <CopyButton text={token} />
                </div>
              </div>
            )}
          </div>

          <div className={css.divider} />

          <div className={css.section}>
            <h3 className={css.sectionTitle}>{t('developer.homeserverUrl')}</h3>
            <div className={css.tokenRow}>
              <code className={css.tokenField}>{homeserverUrl}</code>
              <CopyButton text={homeserverUrl} />
            </div>
          </div>

          {client && (
            <>
              <div className={css.divider} />
              <AccountDataExplorer client={client} />
            </>
          )}
        </>
      )}
    </div>
  );
}

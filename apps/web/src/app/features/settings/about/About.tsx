import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LogoHover } from '@/app/components/AppLoading';
import { ArrowSquareOutIcon } from '@/app/components/icons/directional';
import {
  CaretDownIcon,
  CaretUpIcon,
  GitlabLogoSimpleIcon,
  DownloadSimpleIcon,
  FileTextIcon,
  HeartStraightIcon,
  ShieldCheckIcon,
  SparkleIcon,
} from '@phosphor-icons/react';
import { useSetAtom } from 'jotai';
import type { SoundCredit } from '@wizardchat/core';
import { useClient } from '@/app/data';
import { getAppsOpenAtom, whatsNewOpenAtom } from '@/app/store/atoms';
import { latestWhatsNew } from '@/app/features/whatsNew';
import * as css from '../Settings.css';
import { GITLAB_URL, PRIVACY_POLICY_URL } from '@/const/links';
import * as heroCss from './About.css';
import { displayVersion } from '@/util/versionCheck';
import { useToast } from '@/app/hooks/useToast';
import { getErrorMessage } from '@/util/error';
import { downloadLogs } from '@/util/appLog';

const LIBERAPAY_URL = 'https://liberapay.com/JPK/donate';

const CREDITS = [
  {
    name: 'matrix-rust-sdk',
    details: '© The Matrix.org Foundation C.I.C. · Apache License 2.0',
    url: 'https://github.com/matrix-org/matrix-rust-sdk',
  },
  {
    name: 'Phosphor Icons',
    details: '© Phosphor Icons · MIT License',
    url: 'https://phosphoricons.com',
  },
  {
    name: 'Roboto',
    details: '© The Roboto Project Authors · SIL Open Font License 1.1',
    url: 'https://fonts.google.com/specimen/Roboto',
  },
  {
    name: 'RNNoise',
    details: '© Jean-Marc Valin, Xiph.Org Foundation, Mozilla, Amazon · BSD 3-Clause License',
    url: 'https://github.com/xiph/rnnoise',
  },
  {
    name: 'nnnoiseless',
    details: '© Joe Neeman · BSD 3-Clause License',
    url: 'https://github.com/jneem/nnnoiseless',
  },
];

function CreditRow({ name, details, url }: { name: string; details: string; url: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={heroCss.credit}>
      <span className={heroCss.creditText}>
        <span className={heroCss.creditName}>{name}</span>
        <span className={heroCss.creditDetails}>{details}</span>
      </span>
      <ArrowSquareOutIcon size={16} className={heroCss.creditIcon} />
    </a>
  );
}

function SoundCredits() {
  const { t } = useTranslation();
  const client = useClient();
  const [expanded, setExpanded] = useState(false);
  const [credits, setCredits] = useState<SoundCredit[]>([]);
  useEffect(() => {
    if (expanded && credits.length === 0)
      void client
        .soundboardCredits()
        .then(setCredits)
        .catch(() => {});
  }, [expanded, credits.length, client]);

  return (
    <>
      <button
        type="button"
        className={heroCss.soundsBtn}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? <CaretUpIcon size={16} /> : <CaretDownIcon size={16} />}
        {t('settings.about.sounds')}
      </button>
      {expanded &&
        credits.map((credit) => (
          <CreditRow
            key={credit.url}
            name={credit.title}
            details={`${credit.author} · Freesound · CC0 1.0`}
            url={credit.url}
          />
        ))}
    </>
  );
}

export function About() {
  const { t } = useTranslation();
  // APP_VERSION is injected by Vite define (typed in src/vite-env.d.ts)
  const [version, setVersion] = useState(import.meta.env.APP_VERSION ?? 'unknown');
  const setWhatsNewOpen = useSetAtom(whatsNewOpenAtom);
  const setGetAppsOpen = useSetAtom(getAppsOpenAtom);
  const hasWhatsNew = !!latestWhatsNew('en');
  const toast = useToast();
  const openLogFolder = window.desktopAPI?.openLogFolder;
  const openLogs = () => {
    if (!openLogFolder) {
      void downloadLogs();
      return;
    }
    void openLogFolder().catch((error: unknown) =>
      toast.error(t('common.error', { error: getErrorMessage(error) }))
    );
  };

  useEffect(() => {
    window.desktopAPI?.getAppVersion?.().then((v) => v && setVersion(v));
  }, []);

  return (
    <div>
      <h2 className={css.panelTitle}>{t('settings.about.title')}</h2>

      <div className={heroCss.hero}>
        <LogoHover size={64} />
        <div className={heroCss.heroInfo}>
          <div className={heroCss.nameRow}>
            <span className={heroCss.appName}>WizardChat</span>
            <span className={heroCss.versionTag}>v{displayVersion(version)}</span>
          </div>
          <div className={heroCss.heroActions}>
            <button
              type="button"
              className={heroCss.downloadBtn}
              onClick={() => setGetAppsOpen(true)}
            >
              <DownloadSimpleIcon size={16} />
              {t('getApps.title')}
            </button>
            <a
              href={GITLAB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={heroCss.sourceBtn}
            >
              <GitlabLogoSimpleIcon size={16} />
              {t('settings.about.viewSourceOnGitLab')}
            </a>
            <a
              href={LIBERAPAY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={heroCss.donateBtn}
            >
              <HeartStraightIcon size={16} />
              {t('settings.about.donate')}
            </a>
          </div>
        </div>
      </div>

      <div className={css.section}>
        <h3 className={css.sectionTitle}>{t('settings.about.credits')}</h3>
        <div className={heroCss.credits}>
          {CREDITS.map((credit) => (
            <CreditRow key={credit.name} {...credit} />
          ))}
          <SoundCredits />
        </div>
      </div>

      <div className={heroCss.footerLinks}>
        {hasWhatsNew && (
          <button
            type="button"
            className={heroCss.footerLink}
            onClick={() => setWhatsNewOpen(true)}
          >
            <SparkleIcon size={16} />
            {t('whatsNew.title')}
          </button>
        )}
        <button type="button" className={heroCss.footerLink} onClick={openLogs}>
          <FileTextIcon size={16} />
          {openLogFolder ? t('settings.about.openLogs') : t('settings.about.downloadLogs')}
        </button>
        <a
          href={PRIVACY_POLICY_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={heroCss.footerLink}
        >
          <ShieldCheckIcon size={16} />
          {t('settings.about.privacyPolicy')}
        </a>
      </div>
    </div>
  );
}

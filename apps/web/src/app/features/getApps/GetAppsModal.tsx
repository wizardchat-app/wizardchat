import { useRef, useState } from 'react';
import { useAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import {
  AndroidLogoIcon,
  AppleLogoIcon,
  CaretDownIcon,
  CheckCircleIcon,
  DownloadSimpleIcon,
  GlobeSimpleIcon,
  LinuxLogoIcon,
  WindowsLogoIcon,
} from '@phosphor-icons/react';
import { ArrowSquareOutIcon } from '@/app/components/icons/directional';
import { Dialog } from '@/app/components/Dialog/Dialog';
import { Popover } from '@/app/components/Popover';
import { getAppsOpenAtom } from '@/app/store/atoms';
import { isDesktop } from '@/bridge/desktop';
import { displayVersion } from '@/util/versionCheck';
import {
  FLATHUB_URL,
  IOS_BETA_URL,
  RELEASES_URL,
  WEB_APP_URL,
  detectDesktopPlatform,
  useReleaseAssets,
  type DesktopAsset,
  type DesktopPlatform,
} from './releaseFeed';
import { GooglePlayBadge } from './GooglePlayBadge';
import { WithoutGoogleLink } from './WithoutGoogleLink';
import * as css from './GetAppsModal.css';

type Variant = { labelKey: string } & ({ asset: DesktopAsset } | { href: string });

const DESKTOP: {
  platform: DesktopPlatform;
  name: string;
  Icon: typeof WindowsLogoIcon;
  variants: Variant[];
}[] = [
  {
    platform: 'windows',
    name: 'Windows',
    Icon: WindowsLogoIcon,
    variants: [{ asset: 'windows', labelKey: 'common.download' }],
  },
  {
    platform: 'mac',
    name: 'macOS',
    Icon: AppleLogoIcon,
    variants: [
      { asset: 'mac-arm', labelKey: 'getApps.appleSilicon' },
      { asset: 'mac-intel', labelKey: 'getApps.intel' },
    ],
  },
  {
    platform: 'linux',
    name: 'Linux',
    Icon: LinuxLogoIcon,
    variants: [
      { asset: 'deb', labelKey: 'getApps.deb' },
      { asset: 'rpm', labelKey: 'getApps.rpm' },
      { asset: 'arch', labelKey: 'getApps.arch' },
      { href: FLATHUB_URL, labelKey: 'getApps.flathub' },
      { asset: 'tarball', labelKey: 'getApps.tarball' },
    ],
  },
];

function ExternalButton({
  href,
  primary,
  children,
}: {
  href: string;
  primary?: boolean;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={primary ? css.buttonPrimary : css.button}
    >
      {children}
    </a>
  );
}

function DownloadButton({
  variants,
  link,
  primary,
}: {
  variants: Variant[];
  link: (variant: Variant) => string;
  primary: boolean;
}) {
  const { t } = useTranslation();
  const anchorRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  if (variants.length === 1) {
    return (
      <ExternalButton href={link(variants[0])} primary={primary}>
        <DownloadSimpleIcon size={16} />
        {t('common.download')}
      </ExternalButton>
    );
  }

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className={primary ? css.buttonPrimary : css.button}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <DownloadSimpleIcon size={16} />
        {t('common.download')}
        <CaretDownIcon size={12} weight="bold" />
      </button>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchorRef}
        placement="bottom-start"
        role="menu"
        matchAnchorWidth
        dense
      >
        <div className={css.menu}>
          {variants.map((variant) => (
            <a
              key={variant.labelKey}
              role="menuitem"
              href={link(variant)}
              target="_blank"
              rel="noopener noreferrer"
              className={css.menuItem}
              onClick={() => setOpen(false)}
            >
              {t(variant.labelKey)}
            </a>
          ))}
        </div>
      </Popover>
    </>
  );
}

function DesktopSection() {
  const { t } = useTranslation();
  const [open] = useAtom(getAppsOpenAtom);
  const { data } = useReleaseAssets(open);
  const current = detectDesktopPlatform();
  const link = (variant: Variant) =>
    'href' in variant ? variant.href : (data?.links[variant.asset] ?? RELEASES_URL);
  const desktop = [...DESKTOP].sort(
    (a, b) => Number(b.platform === current) - Number(a.platform === current)
  );

  return (
    <section className={css.section}>
      <h3 className={css.sectionTitle}>{t('getApps.desktop')}</h3>
      <div className={css.grid}>
        {desktop.map(({ platform, name, Icon, variants }) => {
          const mine = platform === current;
          const installed = mine && isDesktop;
          return (
            <div key={platform} className={mine ? css.cardCurrent : css.card}>
              <div className={css.cardHeader}>
                <Icon size={28} weight="fill" className={css.platformIcon} />
                <span className={css.platformName}>{name}</span>
                {mine && !installed && <span className={css.badge}>{t('getApps.yourSystem')}</span>}
              </div>
              <div className={css.actions}>
                {installed ? (
                  <span className={css.installed}>
                    <CheckCircleIcon size={16} weight="fill" />
                    {t('getApps.installed', {
                      version: displayVersion(import.meta.env.APP_VERSION),
                    })}
                  </span>
                ) : (
                  <DownloadButton variants={variants} link={link} primary={mine} />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function MobileSection() {
  const { t } = useTranslation();
  return (
    <section className={css.section}>
      <h3 className={css.sectionTitle}>{t('getApps.mobile')}</h3>
      <div className={css.grid}>
        <div className={isDesktop ? css.cardCurrent : css.card}>
          <div className={css.cardHeader}>
            <AndroidLogoIcon size={32} weight="fill" className={css.platformIcon} />
            <span className={css.platformName}>Android</span>
          </div>
          <p className={css.note}>{t('getApps.androidNote')}</p>
          <div className={css.actions}>
            <GooglePlayBadge height={40} className={css.playBadge} />
            <WithoutGoogleLink />
          </div>
        </div>
        <div className={css.card}>
          <div className={css.cardHeader}>
            <AppleLogoIcon size={32} weight="fill" className={css.platformIcon} />
            <span className={css.platformName}>iOS</span>
            <span className={css.badgeMuted}>{t('getApps.appStoreSoon')}</span>
          </div>
          <p className={css.note}>{t('getApps.iosNote')}</p>
          <div className={css.actions}>
            <ExternalButton href={IOS_BETA_URL}>
              <ArrowSquareOutIcon size={16} />
              {t('getApps.iosBeta')}
            </ExternalButton>
          </div>
        </div>
        {isDesktop && (
          <div className={css.card}>
            <div className={css.cardHeader}>
              <GlobeSimpleIcon size={32} weight="fill" className={css.platformIcon} />
              <span className={css.platformName}>{t('getApps.web')}</span>
            </div>
            <p className={css.note}>{t('getApps.webNote')}</p>
            <div className={css.actions}>
              <ExternalButton href={WEB_APP_URL}>
                <ArrowSquareOutIcon size={16} />
                {t('getApps.openWeb')}
              </ExternalButton>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export function GetAppsModal() {
  const { t } = useTranslation();
  const [open, setOpen] = useAtom(getAppsOpenAtom);

  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      size="lg"
      title={t('getApps.title')}
      subtitle={t('getApps.subtitle')}
      bodyClassName={css.body}
    >
      {isDesktop ? (
        <>
          <MobileSection />
          <DesktopSection />
        </>
      ) : (
        <>
          <DesktopSection />
          <MobileSection />
        </>
      )}
      <footer className={css.footer}>
        <a href={RELEASES_URL} target="_blank" rel="noopener noreferrer" className={css.link}>
          {t('getApps.allReleases')}
        </a>
      </footer>
    </Dialog>
  );
}

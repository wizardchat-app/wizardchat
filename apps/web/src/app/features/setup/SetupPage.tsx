import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Icon } from '@phosphor-icons/react';
import { ArrowLeftIcon } from '@/app/components/icons/directional';
import { LogoHover } from '@/app/components/AppLoading';
import { TitleBar } from '@/app/components/TitleBar';
import { isDesktop } from '@/bridge/desktop';
import * as css from './Setup.css';

const STEPS = ['setup.stepAccount', 'setup.stepSecure', 'setup.stepSettings'];

interface PageProps {
  /** Index of the current step */
  step: number;
  /** Covers an open app that needs its encryption set up again, without the settings step */
  overApp?: boolean;
  /** Shows at the bottom of the page */
  pageEnd?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

/** The page every setup step shows on, from signing in to the settings */
export function SetupPage({ step, overApp, pageEnd, footer, children }: PageProps) {
  const { t } = useTranslation();
  return (
    <div className={overApp ? css.pageOverApp : css.page}>
      {isDesktop && <TitleBar fixed />}
      <main className={css.main}>
        <div className={css.brand}>
          <LogoHover size={96} />
          <span className={css.brandName}>{step === 0 ? t('auth.title') : 'WizardChat'}</span>
          <span className={css.tagline}>{t('auth.tagline')}</span>
        </div>
        <ol className={css.steps}>
          {(overApp ? STEPS.slice(0, 2) : STEPS).map((label, index) => (
            <li
              key={label}
              className={index <= step ? css.stepReached : css.step}
              aria-label={t(label)}
              aria-current={index === step ? 'step' : undefined}
              title={t(label)}
            />
          ))}
        </ol>
        {children}
      </main>
      {pageEnd && <div className={css.pageEnd}>{pageEnd}</div>}
      {footer}
    </div>
  );
}

interface StepProps {
  title: string;
  text?: ReactNode;
  onBack?: () => void;
  children?: ReactNode;
}

export function SetupStep({ title, text, onBack, children }: StepProps) {
  const { t } = useTranslation();
  const titleRef = useRef<HTMLHeadingElement>(null);

  // The button that led here is gone, so keyboards and screen readers continue at the title
  useEffect(() => {
    if (document.activeElement === document.body) titleRef.current?.focus();
  }, []);

  return (
    <div className={css.content}>
      {onBack && (
        <button type="button" className={css.back} onClick={onBack}>
          <ArrowLeftIcon size={16} />
          {t('common.back')}
        </button>
      )}
      <h1 ref={titleRef} tabIndex={-1} className={css.title}>
        {title}
      </h1>
      {text && <p className={css.text}>{text}</p>}
      {children}
    </div>
  );
}

interface OptionProps {
  icon: Icon;
  label: string;
  hint?: string;
  onClick: () => void;
}

export function SetupOption({ icon: OptionIcon, label, hint, onClick }: OptionProps) {
  return (
    <button type="button" className={css.option} onClick={onClick}>
      <OptionIcon size={24} className={css.optionIcon} />
      <span className={css.optionText}>
        {label}
        {hint && <span className={css.optionHint}>{hint}</span>}
      </span>
    </button>
  );
}

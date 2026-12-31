import { useCallback, useEffect, useRef, useState } from 'react';
import { GlobeSimpleIcon } from '@phosphor-icons/react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useSetAtom } from 'jotai';
import { CUSTOM_SERVER, homeserverOptions, initialHomeserver } from '@/client/config';
import {
  discoverAuthCapabilities,
  isPopupClosed,
  type AuthCapabilities,
  type PendingSignIn,
} from '@/app/features/sso/sso';
import { ArrowLeftIcon, ArrowSquareOutIcon } from '@/app/components/icons/directional';
import { Button } from '@/app/components/Button';
import { Select } from '@/app/components/Select';
import { Spinner } from '@/app/components/Spinner';
import { ContextMenu } from '@/app/features/contextMenu/ContextMenu';
import { SignInWithQr } from '@/app/features/qrLogin/SignInWithQr';
import { SetupPage, SetupStep } from '@/app/features/setup/SetupPage';
import * as css from '@/app/features/setup/Setup.css';
import { isDesktop } from '@/bridge/desktop';
import { errorCode } from '@/core/client';
import { loadCredentials, loadCore, normalizeUrl } from '@/client/initMatrix';
import type { MatrixCredentials } from '@/client/types';
import { getErrorMessage } from '@/util/error';
import { displayVersion } from '@/util/versionCheck';
import { credentialsAtom, languageAtom } from '@/app/store/atoms';
import { SUPPORTED_LANGUAGES, languageFlag, languageHint, languageLabel } from '@/i18n/languages';
import { GITLAB_URL, PRIVACY_POLICY_URL } from '@/const/links';
import { LoginForm } from './LoginForm';
import { RegisterForm } from './RegisterForm';
import { ResetPasswordForm } from './ResetPasswordForm';
import type { ServerChoice } from './server';

type Form = 'login' | 'register';
type View = Form | 'serverPage' | 'qr' | 'reset';

const SERVER_CHECK_DELAY_MS = 600;

const withoutScheme = (url: string) =>
  url
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');

const serverUrlOf = (address: string) =>
  homeserverOptions('').find((option) => option.label === address.trim())?.value ??
  normalizeUrl(address);

export function WelcomePage() {
  const [searchParams] = useSearchParams();
  const addMode = searchParams.get('add') === '1';
  const signedIn = !!loadCredentials();

  if (!addMode && signedIn) {
    return <Navigate to="/" replace />;
  }

  return <WelcomeContent canGoBack={addMode && signedIn} />;
}

function WelcomeContent({ canGoBack }: { canGoBack: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const setCredentials = useSetAtom(credentialsAtom);
  const { homeserver } = useParams<{ homeserver?: string }>();

  const [address, setAddress] = useState(() => {
    const { select, customUrl } = initialHomeserver(homeserver);
    return select === CUSTOM_SERVER ? customUrl : withoutScheme(select);
  });
  const serverUrl = serverUrlOf(address);
  const [capabilities, setCapabilities] = useState<AuthCapabilities | null>(null);
  const [form, setForm] = useState<Form>('login');
  const [view, setView] = useState<View>('login');
  const [username, setUsername] = useState('');
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const [signIn, setSignIn] = useState<PendingSignIn | null>(null);

  const checkSeq = useRef(0);
  const checkTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const check = useCallback((url: string) => {
    clearTimeout(checkTimer.current);
    checkTimer.current = undefined;
    const seq = ++checkSeq.current;
    setCapabilities(null);
    if (!url) return;
    void discoverAuthCapabilities(url).then((found) => {
      if (seq === checkSeq.current) setCapabilities(found);
    });
  }, []);

  useEffect(() => {
    void loadCore();
    check(serverUrl);
    return () => clearTimeout(checkTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- later servers are checked when entered
  }, []);

  const show = (next: View) => {
    if (next === 'login' || next === 'register') setForm(next);
    setNotice(undefined);
    setError(undefined);
    setView(next);
  };

  const editServer = (next: string) => {
    setAddress(next);
    setNotice(undefined);
    setError(undefined);
    if (serverUrlOf(next) === serverUrl) return;
    checkSeq.current++;
    setCapabilities(null);
    clearTimeout(checkTimer.current);
    checkTimer.current = setTimeout(() => check(serverUrlOf(next)), SERVER_CHECK_DELAY_MS);
  };

  const onSuccess = (credentials: MatrixCredentials) => {
    setCredentials(credentials);
    navigate('/', { replace: true });
  };

  const onServerPage = (pending: PendingSignIn) => {
    show('serverPage');
    setSignIn(pending);
    pending.done.then(onSuccess, (err: unknown) => {
      show(form);
      if (errorCode(err) === 'popupBlocked') setError(t('setup.popupBlocked'));
      else if (!isPopupClosed(err)) setError(getErrorMessage(err));
    });
  };

  const goBack = () => {
    if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) navigate(-1);
    else navigate('/', { replace: true });
  };

  const server: ServerChoice = {
    address,
    name: withoutScheme(address),
    url: capabilities?.resolvedBaseUrl ?? serverUrl,
    capabilities,
    onEdit: editServer,
    onCommit: () => {
      if (checkTimer.current) check(serverUrl);
    },
    onSelect: (next) => {
      editServer(next);
      if (checkTimer.current) check(serverUrlOf(next));
    },
    onRetry: () => check(serverUrl),
  };
  const formProps = {
    server,
    username,
    onUsernameChange: setUsername,
    error,
    onError: setError,
    onServerPage,
    onSuccess,
  };

  const renderView = () => {
    switch (view) {
      case 'login':
        return (
          <LoginForm
            {...formProps}
            notice={notice}
            onShowQr={() => show('qr')}
            onShowRegister={() => show('register')}
            onShowReset={() => show('reset')}
          />
        );
      case 'register':
        return <RegisterForm {...formProps} onShowLogin={() => show('login')} />;
      case 'serverPage':
        return (
          <SetupStep
            title={t('setup.continueOn', { server: server.name })}
            text={t('setup.serverPageText')}
          >
            <div className={css.waiting}>
              <Spinner size="sm" />
              {t('setup.waitingForServerPage')}
            </div>
            <Button variant="secondary" size="lg" onClick={() => signIn?.reopen()}>
              {t('setup.showServerPage')}
              <ArrowSquareOutIcon size={16} />
            </Button>
            <Button variant="ghost" size="lg" onClick={() => signIn?.cancel()}>
              {t('common.cancel')}
            </Button>
          </SetupStep>
        );
      case 'qr':
        return (
          <SignInWithQr serverUrl={server.url} onBack={() => show('login')} onSuccess={onSuccess} />
        );
      case 'reset':
        return (
          <ResetPasswordForm
            serverUrl={server.url}
            onBack={() => show('login')}
            onDone={() => {
              show('login');
              setNotice(t('auth.resetSuccess'));
            }}
          />
        );
    }
  };

  return (
    <>
      {isDesktop && <ContextMenu />}
      <SetupPage
        step={0}
        pageEnd={
          <>
            {canGoBack && (
              <button type="button" className={css.action} onClick={goBack}>
                <ArrowLeftIcon size={16} />
                {t('setup.backToApp')}
              </button>
            )}
            <LanguageSelect />
          </>
        }
        footer={<Footer />}
      >
        <div key={view} className={css.content}>
          {renderView()}
        </div>
      </SetupPage>
    </>
  );
}

function LanguageSelect() {
  const { t, i18n } = useTranslation();
  const setLanguage = useSetAtom(languageAtom);
  return (
    <Select
      icon={<GlobeSimpleIcon size={16} weight="regular" />}
      aria-label={t('settings.language.languageDisplay')}
      value={i18n.language}
      options={SUPPORTED_LANGUAGES.map((code) => ({
        value: code,
        label: languageLabel(code),
        icon: languageFlag(code) || undefined,
        hint: languageHint(code, i18n.language),
      }))}
      onChange={(code) => {
        if (code === i18n.language) return;
        void i18n.changeLanguage(code);
        setLanguage(code);
      }}
    />
  );
}

function Footer() {
  const { t } = useTranslation();
  const [version, setVersion] = useState(import.meta.env.APP_VERSION ?? 'unknown');

  useEffect(() => {
    window.desktopAPI?.getAppVersion?.().then((v) => v && setVersion(v));
  }, []);

  const links = [
    { href: GITLAB_URL, label: t('auth.sourceCode') },
    { href: PRIVACY_POLICY_URL, label: t('settings.about.privacyPolicy') },
    { href: 'https://matrix.org', label: t('auth.poweredByMatrix') },
  ];
  return (
    <footer className={css.footer}>
      {links.map(({ href, label }) => (
        <a
          key={href}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className={css.footerLink}
        >
          {label}
        </a>
      ))}
      <span>v{displayVersion(version)}</span>
    </footer>
  );
}

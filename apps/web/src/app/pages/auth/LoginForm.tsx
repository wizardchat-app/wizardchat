import { useState } from 'react';
import { QrCodeIcon } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { login } from '@/client/initMatrix';
import { errorCode } from '@/core/client';
import type { MatrixCredentials } from '@/client/types';
import { getErrorMessage } from '@/util/error';
import { startOAuthLogin, startSsoLogin, type PendingSignIn } from '@/app/features/sso/sso';
import { ArrowSquareOutIcon } from '@/app/components/icons/directional';
import { Button } from '@/app/components/Button';
import { Input } from '@/app/components/Input';
import { SetupStep } from '@/app/features/setup/SetupPage';
import * as css from '@/app/features/setup/Setup.css';
import { IdentityProviders, ServerProblem, serverUsable } from './server';
import type { ServerChoice } from './server';
import { ServerField } from './ServerField';

interface Props {
  server: ServerChoice;
  username: string;
  onUsernameChange: (value: string) => void;
  notice?: string;
  error?: string;
  onError: (error?: string) => void;
  onServerPage: (signIn: PendingSignIn) => void;
  onSuccess: (credentials: MatrixCredentials) => void;
  onShowQr: () => void;
  onShowRegister: () => void;
  onShowReset: () => void;
}

export function LoginForm({
  server,
  username,
  onUsernameChange,
  notice,
  error,
  onError,
  onServerPage,
  onSuccess,
  onShowQr,
  onShowRegister,
  onShowReset,
}: Props) {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.SubmitEvent) => {
    e.preventDefault();
    if (loading) return;
    if (!username.trim() || !password) {
      onError(t('auth.fillAllFields'));
      return;
    }
    setLoading(true);
    onError(undefined);
    try {
      onSuccess(await login(server.url, username.trim(), password));
    } catch (err) {
      onError(
        errorCode(err) === 'invalidCredentials'
          ? t('auth.errors.credentials')
          : getErrorMessage(err)
      );
      setLoading(false);
    }
  };

  const methods = () => {
    if (!serverUsable(server)) return <ServerProblem server={server} />;
    const { delegatedAuth, qrLogin, hasPasswordLogin, ssoProviders } = server.capabilities;
    if (delegatedAuth)
      return (
        <>
          <Button size="lg" onClick={() => onServerPage(startOAuthLogin(server.url))}>
            {t('setup.continueOn', { server: server.name })}
            <ArrowSquareOutIcon size={16} />
          </Button>
          {qrLogin && (
            <Button size="lg" variant="secondary" onClick={onShowQr}>
              <QrCodeIcon size={20} />
              {t('auth.qr.signInTitle')}
            </Button>
          )}
        </>
      );
    if (!hasPasswordLogin && ssoProviders.length === 0)
      return <p className={css.error}>{t('auth.noLoginMethod')}</p>;
    return (
      <>
        {hasPasswordLogin && (
          <form className={css.form} onSubmit={submit}>
            <Input
              type="text"
              placeholder={t('auth.username')}
              aria-label={t('auth.username')}
              value={username}
              onChange={(e) => onUsernameChange(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
            />
            <Input
              type="password"
              placeholder={t('auth.password')}
              aria-label={t('auth.password')}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              showPasswordToggle
            />
            <div className={css.row}>
              <button type="button" className={css.action} onClick={onShowReset}>
                {t('auth.forgotPassword')}
              </button>
            </div>
            <Button type="submit" size="lg" loading={loading}>
              {t('auth.login')}
            </Button>
          </form>
        )}
        {ssoProviders.length > 0 && (
          <>
            {hasPasswordLogin && <div className={css.divider}>{t('common.or')}</div>}
            <IdentityProviders
              providers={ssoProviders}
              onSelect={(idpId) => onServerPage(startSsoLogin(server.url, idpId))}
            />
          </>
        )}
      </>
    );
  };

  return (
    <SetupStep title={t('auth.login')}>
      {notice && <p className={css.success}>{notice}</p>}
      <ServerField server={server} disabled={loading} />
      {methods()}
      {error && (
        <p className={css.error} role="alert">
          {error}
        </p>
      )}
      <div className={css.row}>
        <span>
          {t('auth.noAccount')}{' '}
          <button type="button" className={css.action} onClick={onShowRegister}>
            {t('auth.registerSubmit')}
          </button>
        </span>
      </div>
    </SetupStep>
  );
}

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { WizardClient } from '@wizardchat/core';
import { clientConfig } from '@/client/config';
import { register } from '@/client/initMatrix';
import type { MatrixCredentials } from '@/client/types';
import { getErrorMessage, MatrixErrorCode } from '@/util/error';
import { matrixErrcode } from '@/app/features/auth/matrixError';
import {
  startOAuthLogin,
  startSsoLogin,
  RegisterStatus,
  type PendingSignIn,
} from '@/app/features/sso/sso';
import { ArrowSquareOutIcon } from '@/app/components/icons/directional';
import { Button } from '@/app/components/Button';
import { Input } from '@/app/components/Input';
import { SetupStep } from '@/app/features/setup/SetupPage';
import * as css from '@/app/features/setup/Setup.css';
import { SERVER_LIST_URL } from '@/const/links';
import { MIN_PASSWORD_LENGTH, NewPasswordInput } from './NewPasswordInput';
import { IdentityProviders, ServerProblem, serverUsable } from './server';
import type { ServerChoice } from './server';
import { ServerField } from './ServerField';

const LOCALPART_RE = /^[a-z0-9._=\-/+]+$/;
const USERNAME_CHECK_DELAY_MS = 500;

type UsernameState = 'idle' | 'checking' | 'available' | 'taken' | 'reserved' | 'invalid';

const USERNAME_ERRORS: Partial<Record<UsernameState, string>> = {
  taken: 'auth.usernameTaken',
  reserved: 'auth.usernameReserved',
  invalid: 'auth.usernameInvalidChars',
};

/** WizardChat can only finish sign-ups that ask for nothing but a name and a password */
const needsNothingElse = (flows: string[][]) =>
  flows.length === 0 ||
  flows.some((stages) => stages.length === 1 && stages[0] === 'm.login.dummy');

interface Props {
  server: ServerChoice;
  username: string;
  onUsernameChange: (value: string) => void;
  error?: string;
  onError: (error?: string) => void;
  onServerPage: (signIn: PendingSignIn) => void;
  onSuccess: (credentials: MatrixCredentials) => void;
  onShowLogin: () => void;
}

export function RegisterForm({
  server,
  username,
  onUsernameChange,
  error,
  onError,
  onServerPage,
  onSuccess,
  onShowLogin,
}: Props) {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const [usernameState, setUsernameState] = useState<UsernameState>('idle');
  const [loading, setLoading] = useState(false);

  const localpart = username.trim().replace(/^@/, '');
  const fullId = localpart ? `@${localpart}:${server.name}` : '';
  const { capabilities } = server;
  const flowsSupported = needsNothingElse(capabilities?.registerFlows ?? []);
  const passwordRegister =
    !!capabilities &&
    !capabilities.delegatedAuth &&
    capabilities.registerStatus === RegisterStatus.Available &&
    flowsSupported;

  useEffect(() => {
    if (!localpart || !passwordRegister) {
      setUsernameState('idle');
      return;
    }
    if (!LOCALPART_RE.test(localpart)) {
      setUsernameState('invalid');
      return;
    }
    setUsernameState('checking');
    let cancelled = false;
    const timer = setTimeout(() => {
      WizardClient.usernameAvailable(server.url, localpart)
        .then((available) => {
          if (!cancelled) setUsernameState(available ? 'available' : 'taken');
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          const errcode = matrixErrcode(err);
          if (errcode === MatrixErrorCode.USER_IN_USE) setUsernameState('taken');
          else if (errcode === MatrixErrorCode.INVALID_USERNAME) setUsernameState('invalid');
          else if (errcode === MatrixErrorCode.EXCLUSIVE) setUsernameState('reserved');
          else setUsernameState('idle');
        });
    }, USERNAME_CHECK_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [localpart, server.url, passwordRegister]);

  const usernameErrorKey = USERNAME_ERRORS[usernameState];
  const usernameHint = !fullId
    ? undefined
    : usernameState === 'available'
      ? t('auth.usernameAvailable', { id: fullId })
      : usernameState === 'checking'
        ? t('auth.usernameChecking', { id: fullId })
        : t('auth.usernameHint', { id: fullId });

  const canSubmit = !!localpart && password.length >= MIN_PASSWORD_LENGTH && !usernameErrorKey;

  const submit = async (e: React.SubmitEvent) => {
    e.preventDefault();
    if (loading || !canSubmit) return;
    setLoading(true);
    onError(undefined);
    try {
      onSuccess(await register(server.url, localpart, password));
    } catch (err) {
      const message = getErrorMessage(err);
      const errcode = matrixErrcode(err);
      if (errcode === MatrixErrorCode.USER_IN_USE) setUsernameState('taken');
      else if (errcode === MatrixErrorCode.EXCLUSIVE) setUsernameState('reserved');
      else if (errcode === MatrixErrorCode.INVALID_USERNAME) onError(t('auth.invalidUsername'));
      else if (errcode === MatrixErrorCode.WEAK_PASSWORD)
        onError(t('auth.weakPassword', { error: message }));
      else onError(t('common.error', { error: message }));
      setLoading(false);
    }
  };

  const methods = () => {
    if (!serverUsable(server)) return <ServerProblem server={server} />;
    const { delegatedAuth, registerStatus, ssoProviders } = server.capabilities;
    if (delegatedAuth)
      return (
        <Button size="lg" onClick={() => onServerPage(startOAuthLogin(server.url, true))}>
          {t('setup.continueOn', { server: server.name })}
          <ArrowSquareOutIcon size={16} />
        </Button>
      );
    const sso = ssoProviders.length > 0;
    return (
      <>
        {passwordRegister && (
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
              helperText={usernameErrorKey ? undefined : usernameHint}
              error={usernameErrorKey && t(usernameErrorKey)}
            />
            <NewPasswordInput value={password} onChange={setPassword} />
            <Button type="submit" size="lg" disabled={!canSubmit} loading={loading}>
              {t('auth.registerSubmit')}
            </Button>
          </form>
        )}
        {sso && (
          <>
            {passwordRegister && <div className={css.divider}>{t('common.or')}</div>}
            <IdentityProviders
              providers={ssoProviders}
              onSelect={(idpId) => onServerPage(startSsoLogin(server.url, idpId))}
            />
          </>
        )}
        {!passwordRegister && !sso && (
          <p className={css.error}>
            {t(
              registerStatus === RegisterStatus.RateLimited
                ? 'auth.registrationRateLimited'
                : flowsSupported
                  ? 'auth.registrationUnavailable'
                  : 'setup.registerElsewhere'
            )}
          </p>
        )}
      </>
    );
  };

  return (
    <SetupStep title={t('setup.registerTitle')}>
      <ServerField server={server} disabled={loading} />
      {clientConfig().allowCustomHomeservers && (
        <a href={SERVER_LIST_URL} target="_blank" rel="noopener noreferrer" className={css.link}>
          {t('auth.whichServer')}
        </a>
      )}
      {methods()}
      {error && (
        <p className={css.error} role="alert">
          {error}
        </p>
      )}
      <div className={css.row}>
        <span>
          {t('auth.haveAccount')}{' '}
          <button type="button" className={css.action} onClick={onShowLogin}>
            {t('auth.login')}
          </button>
        </span>
      </div>
    </SetupStep>
  );
}

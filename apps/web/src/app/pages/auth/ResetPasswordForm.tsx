import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getErrorMessage } from '@/util/error';
import { matrixErrcode } from '@/app/features/auth/matrixError';
import { generateClientSecret } from '@/util/clientSecret';
import { requestPasswordReset, completePasswordReset } from '@/app/features/sso/sso';
import { Button } from '@/app/components/Button';
import { Input } from '@/app/components/Input';
import { SetupStep } from '@/app/features/setup/SetupPage';
import * as css from '@/app/features/setup/Setup.css';
import { MIN_PASSWORD_LENGTH, NewPasswordInput } from './NewPasswordInput';

interface Props {
  serverUrl: string;
  onBack: () => void;
  onDone: () => void;
}

export function ResetPasswordForm({ serverUrl, onBack, onDone }: Props) {
  const { t } = useTranslation();
  const [clientSecret] = useState(generateClientSecret);
  const [sid, setSid] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);

  const run = async (action: () => Promise<void>, message: (err: unknown) => string) => {
    if (loading) return;
    setLoading(true);
    setError(undefined);
    try {
      await action();
    } catch (err) {
      setError(message(err));
    } finally {
      setLoading(false);
    }
  };

  const sendLink = (e: React.SubmitEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setError(t('auth.emailRequired'));
      return;
    }
    void run(
      async () => setSid(await requestPasswordReset(serverUrl, email.trim(), clientSecret)),
      (err) =>
        matrixErrcode(err) === 'M_UNRECOGNIZED' ? t('auth.resetNotSupported') : getErrorMessage(err)
    );
  };

  const savePassword = (e: React.SubmitEvent) => {
    e.preventDefault();
    if (!sid || password.length < MIN_PASSWORD_LENGTH) return;
    void run(
      async () => {
        await completePasswordReset(serverUrl, sid, clientSecret, password);
        onDone();
      },
      (err) =>
        matrixErrcode(err) === 'M_UNAUTHORIZED'
          ? t('auth.resetClickLinkFirst')
          : getErrorMessage(err)
    );
  };

  const errorText = error && (
    <p className={css.error} role="alert">
      {error}
    </p>
  );

  if (sid)
    return (
      <SetupStep
        key="password"
        title={t('auth.resetComplete')}
        text={t('auth.resetLinkSent')}
        onBack={() => {
          setSid(null);
          setError(undefined);
        }}
      >
        <form className={css.form} onSubmit={savePassword}>
          <NewPasswordInput value={password} onChange={setPassword} />
          {errorText}
          <Button
            type="submit"
            size="lg"
            disabled={password.length < MIN_PASSWORD_LENGTH}
            loading={loading}
          >
            {t('auth.resetComplete')}
          </Button>
        </form>
      </SetupStep>
    );

  return (
    <SetupStep
      key="email"
      title={t('auth.resetTitle')}
      text={t('auth.resetEmailPrompt')}
      onBack={onBack}
    >
      <form className={css.form} onSubmit={sendLink}>
        <Input
          type="email"
          placeholder={t('auth.emailPlaceholder')}
          aria-label={t('auth.emailPlaceholder')}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
        />
        {errorText}
        <Button type="submit" size="lg" loading={loading}>
          {t('auth.resetSendCode')}
        </Button>
      </form>
    </SetupStep>
  );
}

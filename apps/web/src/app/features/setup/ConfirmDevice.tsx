import { useEffect, useRef, useState } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { DevicesIcon, KeyIcon } from '@phosphor-icons/react';
import type { WizardClient } from '@wizardchat/core';
import { Button } from '@/app/components/Button';
import { Textarea } from '@/app/components/Input';
import { Spinner } from '@/app/components/Spinner';
import {
  applyRecoveryKey,
  evaluateSessionVerification,
} from '@/app/features/device/sessionVerification';
import { startSasVerification } from '@/app/features/device/startSasVerification';
import { sessionVerificationAtom, type EmojiVerificationState } from '@/app/store/atoms';
import { getErrorMessage } from '@/util/error';
import { StartOver } from './RecoveryKeySetup';
import { SetupOption, SetupStep } from './SetupPage';
import * as css from './Setup.css';

type View = 'choose' | 'device' | 'key' | 'startOver' | 'skip';

interface Props {
  client: WizardClient;
  /** The user confirms with what the account already has */
  onKeepExisting: () => void;
  onStartOver: () => void;
  onSkip: () => void;
}

/** Confirms a new device of an account that already has encryption */
export function ConfirmDevice({ client, onKeepExisting, onStartOver, onSkip }: Props) {
  const { t } = useTranslation();
  const { hasOtherVerifiedSession, hasRecoveryKey } = useAtomValue(sessionVerificationAtom);
  const [view, setView] = useState<View>('choose');
  const choose = () => setView('choose');
  const confirmWith = (way: 'device' | 'key') => {
    onKeepExisting();
    setView(way);
  };
  const canConfirm = hasOtherVerifiedSession || hasRecoveryKey;

  switch (view) {
    case 'device':
      return <CompareEmojis client={client} onBack={choose} />;
    case 'key':
      return <EnterRecoveryKey client={client} onBack={choose} />;
    case 'startOver':
      return <StartOver onConfirm={onStartOver} onBack={choose} />;
    case 'skip':
      return (
        <SetupStep
          key="skip"
          title={t('verification.thisDevice.skipConfirmTitle')}
          text={t('verification.thisDevice.skipConfirmBody')}
          onBack={choose}
        >
          <Button variant="secondary" size="lg" onClick={onSkip}>
            {t('verification.thisDevice.skipConfirm')}
          </Button>
        </SetupStep>
      );
    case 'choose':
      return (
        <SetupStep
          key="choose"
          title={t('setup.confirmTitle')}
          text={canConfirm ? t('setup.confirmText') : t('verification.thisDevice.noWayToConfirm')}
        >
          {canConfirm ? (
            <div className={css.options}>
              {hasOtherVerifiedSession && (
                <SetupOption
                  icon={DevicesIcon}
                  label={t('verification.thisDevice.useOtherDevice')}
                  hint={t('setup.otherDeviceHint')}
                  onClick={() => confirmWith('device')}
                />
              )}
              {hasRecoveryKey && (
                <SetupOption
                  icon={KeyIcon}
                  label={t('verification.thisDevice.useRecoveryKey')}
                  hint={t('setup.recoveryKeyHint')}
                  onClick={() => confirmWith('key')}
                />
              )}
            </div>
          ) : (
            <Button size="lg" onClick={() => setView('startOver')}>
              {t('setup.startOver')}
            </Button>
          )}
          <div className={css.row}>
            {canConfirm && (
              <button type="button" className={css.action} onClick={() => setView('startOver')}>
                {t('setup.cantConfirm')}
              </button>
            )}
            <button type="button" className={css.action} onClick={() => setView('skip')}>
              {t('verification.thisDevice.skip')}
            </button>
          </div>
        </SetupStep>
      );
  }
}

function CompareEmojis({ client, onBack }: { client: WizardClient; onBack: () => void }) {
  const { t } = useTranslation();
  const [state, setState] = useState<EmojiVerificationState>({ open: true, phase: 'waiting' });
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const finished = useRef(false);
  finished.current = state.phase === 'done' || state.phase === 'cancelled';

  useEffect(() => {
    let left = false;
    let stop: (() => void) | undefined;
    let cancel: (() => void) | undefined;
    const start = async () => {
      // React's development mode mounts twice, and other devices drop overlapping requests
      await Promise.resolve();
      if (left) return;
      try {
        const request = await client.requestSelfVerification();
        cancel = () => void request.cancel().catch(() => {});
        if (left) cancel();
        else stop = startSasVerification(request, setState);
      } catch (err) {
        if (!left) setError(getErrorMessage(err));
      }
    };
    void start();
    return () => {
      left = true;
      stop?.();
      if (!finished.current) cancel?.();
    };
  }, [client, attempt]);

  const retry = () => {
    setState({ open: true, phase: 'waiting' });
    setConfirmed(false);
    setError(undefined);
    setAttempt((n) => n + 1);
  };

  if (error || state.phase === 'cancelled')
    return (
      <SetupStep
        key="cancelled"
        title={t('verification.cancelled')}
        text={error ?? t('verification.cancelledNote')}
        onBack={onBack}
      >
        <Button size="lg" onClick={retry}>
          {t('common.retry')}
        </Button>
      </SetupStep>
    );

  if (confirmed || state.phase === 'done')
    return (
      <SetupStep key="confirmed" title={t('setup.almostDone')}>
        <div className={css.waiting}>
          <Spinner size="sm" />
          {t('setup.waitingForOtherDevice')}
        </div>
      </SetupStep>
    );

  if (state.phase === 'comparing')
    return (
      <SetupStep
        key="comparing"
        title={t('setup.compareTitle')}
        text={t('verification.compareEmojis')}
      >
        <div className={css.emojis}>
          {state.emojis?.map(({ symbol, description }, index) => (
            <span key={index} className={css.emoji}>
              <span className={css.emojiSymbol}>{symbol}</span>
              {description}
            </span>
          ))}
        </div>
        <Button
          size="lg"
          onClick={() => {
            setConfirmed(true);
            state.request
              ?.confirm()
              .catch(() => setState((prev) => ({ ...prev, phase: 'cancelled' })));
          }}
        >
          {t('verification.theyMatch')}
        </Button>
        <Button
          size="lg"
          variant="secondary"
          onClick={() => {
            void state.request?.mismatch().catch(() => {});
            setState((prev) => ({ ...prev, phase: 'cancelled' }));
          }}
        >
          {t('verification.theyDontMatch')}
        </Button>
      </SetupStep>
    );

  return (
    <SetupStep
      key="waiting"
      title={t('setup.otherDeviceTitle')}
      text={t('verification.otherDeviceHint')}
      onBack={onBack}
    >
      <div className={css.waiting}>
        <Spinner size="sm" />
        {t('verification.waitingForOtherDevice')}
      </div>
    </SetupStep>
  );
}

function EnterRecoveryKey({ client, onBack }: { client: WizardClient; onBack: () => void }) {
  const { t } = useTranslation();
  const setVerification = useSetAtom(sessionVerificationAtom);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.SubmitEvent) => {
    e.preventDefault();
    if (!value.trim() || loading) return;
    setLoading(true);
    setError(undefined);
    try {
      const result = await applyRecoveryKey(client, value.trim());
      if (result === 'verified') {
        const next = await evaluateSessionVerification(client);
        if (next) setVerification(next);
        return;
      }
      setError(
        t(
          result === 'invalid-key'
            ? 'settings.encryption.wrongKey'
            : 'verification.thisDevice.noIdentityBackup'
        )
      );
    } catch (err) {
      setError(t('common.error', { error: getErrorMessage(err) }));
    }
    setLoading(false);
  };

  return (
    <SetupStep
      key="enter-key"
      title={t('settings.keyBackup.enterRecoveryKeyTitle')}
      onBack={onBack}
    >
      <form className={css.form} onSubmit={submit}>
        <Textarea
          className={css.keyInput}
          aria-label={t('settings.encryption.recoveryKey')}
          placeholder="EsTq XofW VuGm Tele ..."
          dir="ltr"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(undefined);
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }}
          error={error}
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          autoFocus
        />
        <Button type="submit" size="lg" disabled={!value.trim()} loading={loading}>
          {t('common.confirm')}
        </Button>
      </form>
    </SetupStep>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSetAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { CheckIcon, CopyIcon, DownloadSimpleIcon } from '@phosphor-icons/react';
import type { WizardClient } from '@wizardchat/core';
import { readSetupStage, writeSetupStage } from '@/core/setupStage';
import { ArrowSquareOutIcon } from '@/app/components/icons/directional';
import { Button } from '@/app/components/Button';
import { Input } from '@/app/components/Input';
import { Spinner } from '@/app/components/Spinner';
import { resetIdentityWithUia } from '@/app/features/keybackup/crossSigningUia';
import { evaluateSessionVerification } from '@/app/features/device/sessionVerification';
import { latestWhatsNew } from '@/app/features/whatsNew/whatsNew';
import {
  sessionVerificationAtom,
  whatsNewSeenAtom,
  type CrossSigningUiaState,
} from '@/app/store/atoms';
import { downloadBlob } from '@/util/dom';
import { getErrorMessage } from '@/util/error';
import { SetupStep } from './SetupPage';
import * as css from './Setup.css';

const LOCK_PREFIX = 'wizardchat-key-setup:';

/** One tab at a time: a second one would replace the keys the first just made */
function acquireSetupLock(userId: string, signal: AbortSignal): Promise<void> {
  if (!navigator.locks) return Promise.resolve();
  return new Promise((resolve, reject) => {
    navigator.locks
      .request(`${LOCK_PREFIX}${userId}`, { signal }, () => {
        if (signal.aborted) return undefined;
        resolve();
        return new Promise<void>((release) =>
          signal.addEventListener('abort', () => release(), { once: true })
        );
      })
      .catch(reject);
  });
}

type Phase =
  | { kind: 'working' }
  | { kind: 'existing' }
  | { kind: 'key'; key: string }
  | { kind: 'error'; message: string };

interface Props {
  client: WizardClient;
  userId: string;
  /** The user agreed to replace the encryption the account already has */
  replace: boolean;
  onReplace: () => void;
  /** Unset when there is nothing to go back to */
  onCancel?: () => void;
  onDone: () => void;
}

/** Makes the account's encryption keys and shows the recovery key until it is saved */
export function RecoveryKeySetup({ client, userId, replace, onReplace, onCancel, onDone }: Props) {
  const { t, i18n } = useTranslation();
  const setVerification = useSetAtom(sessionVerificationAtom);
  const setWhatsNewSeen = useSetAtom(whatsNewSeenAtom);
  const [phase, setPhase] = useState<Phase>({ kind: 'working' });
  const [uia, setUia] = useState<CrossSigningUiaState>({ open: false, offerSso: false });
  const [attempt, setAttempt] = useState(0);
  const latest = useRef({ replace, onCancel, onDone });
  latest.current = { replace, onCancel, onDone };
  const identityMade = useRef(false);

  useEffect(() => {
    const abort = new AbortController();
    const { signal } = abort;

    const run = async () => {
      await acquireSetupLock(userId, signal);
      const before = await evaluateSessionVerification(client);
      if (signal.aborted) return;
      if (!before) throw new Error(t('common.connectionFailed'));

      const makingIdentity =
        !identityMade.current && (latest.current.replace || before.status !== 'verified');
      if (!makingIdentity && readSetupStage(userId) !== 'key') {
        setVerification(before);
        latest.current.onDone();
        return;
      }
      if (makingIdentity) {
        const existing =
          before.status !== 'no-identity' ||
          (await client.encryptionStatus()).recovery !== 'disabled' ||
          (await client.keyBackupExistsOnServer());
        if (signal.aborted) return;
        if (existing && !latest.current.replace) {
          setPhase({ kind: 'existing' });
          return;
        }
        writeSetupStage(userId, 'key');
        await resetIdentityWithUia(client, setUia, t);
        identityMade.current = true;
        if (!existing) setWhatsNewSeen(latestWhatsNew(i18n.language)?.version ?? null);
      }
      if (signal.aborted) return;

      const { recovery } = await client.encryptionStatus();
      const key =
        !makingIdentity && recovery !== 'disabled'
          ? await client.resetRecoveryKey()
          : await client.enableRecovery();
      if (signal.aborted) return;
      setPhase({ kind: 'key', key });
      const after = await evaluateSessionVerification(client).catch(() => null);
      if (after) setVerification(after);
    };

    run().catch((err: unknown) => {
      if (signal.aborted) return;
      setUia({ open: false, offerSso: false });
      const { onCancel: cancel } = latest.current;
      if (err instanceof Error && err.message === 'UIA cancelled' && cancel) cancel();
      else setPhase({ kind: 'error', message: getErrorMessage(err) });
    });
    return () => abort.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new language mustn't make a new key
  }, [client, userId, attempt]);

  const retry = () => {
    setPhase({ kind: 'working' });
    setAttempt((n) => n + 1);
  };

  if (phase.kind === 'key') return <SaveRecoveryKey value={phase.key} onSaved={onDone} />;
  if (phase.kind === 'existing')
    return (
      <StartOver
        onConfirm={() => {
          onReplace();
          latest.current.replace = true;
          retry();
        }}
      />
    );
  if (phase.kind === 'error')
    return (
      <SetupStep key="error" title={t('setup.keyFailedTitle')} onBack={onCancel}>
        <p className={css.error} role="alert">
          {phase.message}
        </p>
        <Button size="lg" onClick={retry}>
          {t('common.retry')}
        </Button>
      </SetupStep>
    );
  if (uia.open)
    return uia.resetUrl ? (
      <ApproveOnServer url={uia.resetUrl} onCancel={() => uia.resolve?.(null)} />
    ) : (
      <ConfirmPassword state={uia} setState={setUia} server={serverOf(userId)} />
    );
  return (
    <SetupStep key="working" title={t('verification.thisDevice.setupTitle')}>
      <div className={css.waiting}>
        <Spinner size="sm" />
        {t('setup.makingKey')}
      </div>
    </SetupStep>
  );
}

const serverOf = (userId: string) => userId.slice(userId.indexOf(':') + 1);

export function StartOver({ onConfirm, onBack }: { onConfirm: () => void; onBack?: () => void }) {
  const { t } = useTranslation();
  return (
    <SetupStep
      key="start-over"
      title={t('setup.startOverTitle')}
      text={t('setup.startOverText')}
      onBack={onBack}
    >
      <Button variant="danger" size="lg" onClick={onConfirm}>
        {t('setup.startOver')}
      </Button>
    </SetupStep>
  );
}

function ConfirmPassword({
  state,
  setState,
  server,
}: {
  state: CrossSigningUiaState;
  setState: (state: CrossSigningUiaState) => void;
  server: string;
}) {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const answer = (result: Parameters<NonNullable<CrossSigningUiaState['resolve']>>[0]) => {
    setState({ open: false, offerSso: false });
    state.resolve?.(result);
  };
  return (
    <SetupStep
      key="password"
      title={t('setup.passwordTitle')}
      text={t('setup.passwordText', { server })}
      onBack={() => answer(null)}
    >
      <form
        className={css.form}
        onSubmit={(e: React.SubmitEvent) => {
          e.preventDefault();
          if (password) answer({ type: 'password', password });
        }}
      >
        <Input
          type="password"
          placeholder={t('auth.password')}
          aria-label={t('auth.password')}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          showPasswordToggle
          error={state.error}
        />
        <Button type="submit" size="lg" disabled={!password}>
          {t('common.confirm')}
        </Button>
      </form>
      {state.offerSso && (
        <>
          <div className={css.divider}>{t('common.or')}</div>
          <Button variant="secondary" size="lg" onClick={() => answer({ type: 'sso' })}>
            {t('common.continueWithSso')}
            <ArrowSquareOutIcon size={16} />
          </Button>
        </>
      )}
    </SetupStep>
  );
}

function ApproveOnServer({ url, onCancel }: { url: string; onCancel: () => void }) {
  const { t } = useTranslation();
  return (
    <SetupStep
      key="approve"
      title={t('setup.approveTitle')}
      text={t('setup.approveText')}
      onBack={onCancel}
    >
      <Button size="lg" onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}>
        {t('settings.keyBackup.uiaResetCta')}
        <ArrowSquareOutIcon size={16} />
      </Button>
      <div className={css.waiting}>
        <Spinner size="sm" />
        {t('setup.waitingForApproval')}
      </div>
    </SetupStep>
  );
}

function SaveRecoveryKey({ value, onSaved }: { value: string; onSaved: () => void }) {
  const { t } = useTranslation();
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState<'done' | 'failed' | null>(null);

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied('done');
      setSaved(true);
    } catch {
      setCopied('failed');
    }
  }, [value]);

  return (
    <SetupStep key="key" title={t('setup.saveKeyTitle')} text={t('setup.saveKeyText')}>
      <div className={css.recoveryKey} dir="ltr">
        {value}
      </div>
      <div className={css.pair}>
        <Button variant="secondary" onClick={() => void copy()}>
          {copied === 'done' ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
          {t(
            copied === 'done'
              ? 'common.copied'
              : copied === 'failed'
                ? 'common.copyFailed'
                : 'common.copy'
          )}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            downloadBlob(new Blob([value], { type: 'text/plain' }), 'wizardchat-recovery-key.txt');
            setSaved(true);
          }}
        >
          <DownloadSimpleIcon size={16} />
          {t('common.download')}
        </Button>
      </div>
      <Button size="lg" disabled={!saved} onClick={onSaved}>
        {t('setup.keySaved')}
      </Button>
    </SetupStep>
  );
}

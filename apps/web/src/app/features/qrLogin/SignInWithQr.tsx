import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QrLoginControl, WizardClient } from '@wizardchat/core';
import { Button } from '@/app/components/Button';
import { Input } from '@/app/components/Input';
import { Spinner } from '@/app/components/Spinner';
import { SetupStep } from '@/app/features/setup/SetupPage';
import type { MatrixCredentials } from '@/client/types';
import { appInfo, loadCore } from '@/client/initMatrix';
import { toCredentials } from '@/client/accounts';
import { activeAccount, deleteStore, newStoreConfig } from '@/core/storage';
import { rememberSignIn } from '@/core/client';
import { QrCode } from './QrCode';
import { decodeQrData, failureKey, reasonOf } from './failure';
import * as css from './QrLogin.css';

type Phase =
  | { kind: 'starting' }
  | { kind: 'showQr'; code: Uint8Array }
  | { kind: 'enterCheckCode' }
  | { kind: 'showCheckCode'; checkCode: string }
  | { kind: 'waitingForApproval'; checkCode?: string; userCode?: string }
  | { kind: 'finishing' }
  | { kind: 'error'; messageKey: string };

export function SignInWithQr({
  serverUrl,
  onBack,
  onSuccess,
}: {
  serverUrl: string;
  onBack: () => void;
  onSuccess: (credentials: MatrixCredentials) => void;
}) {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<Phase>({ kind: 'starting' });
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;

  const [enteredCode, setEnteredCode] = useState('');
  const [codeError, setCodeError] = useState(false);
  const controlRef = useRef<QrLoginControl | null>(null);

  useEffect(() => {
    let aborted = false;
    const fail = (messageKey: string) => {
      if (!aborted) setPhase({ kind: 'error', messageKey });
    };
    const control = new QrLoginControl();
    controlRef.current = control;
    const store = newStoreConfig();
    (async () => {
      await loadCore();
      const client = await WizardClient.loginWithQr(
        serverUrl,
        store,
        appInfo(),
        null,
        control,
        (status) => {
          if (aborted) return;
          switch (status.type) {
            case 'showQr':
              setPhase({ kind: 'showQr', code: decodeQrData(status.data) });
              return;
            case 'enterCheckCode':
              setPhase({ kind: 'enterCheckCode' });
              return;
            case 'showCheckCode':
              setPhase({ kind: 'showCheckCode', checkCode: String(status.code).padStart(2, '0') });
              return;
            case 'waitingForApproval':
              setPhase((current) => ({
                kind: 'waitingForApproval',
                checkCode: current.kind === 'showCheckCode' ? current.checkCode : undefined,
                userCode: status.user_code ?? undefined,
              }));
              return;
            case 'syncingSecrets':
            case 'done':
              setPhase({ kind: 'finishing' });
              return;
          }
        }
      );
      if (aborted) {
        await client.logout().catch(() => {});
        client.free();
        await deleteStore(store);
        return;
      }
      setPhase({ kind: 'finishing' });
      rememberSignIn(client.session(), store);
      client.free();
      onSuccessRef.current(toCredentials(activeAccount()!));
    })().catch(async (err: unknown) => {
      console.error('[qrLogin]', err);
      await deleteStore(store);
      fail(failureKey(reasonOf(err)));
    });
    return () => {
      aborted = true;
      void control.cancel().catch(() => {});
    };
  }, [serverUrl]);

  const sendCheckCode = async () => {
    const control = controlRef.current;
    if (!control) return;
    if (!/^\d{2}$/.test(enteredCode.trim())) {
      setCodeError(true);
      return;
    }
    setPhase({ kind: 'finishing' });
    try {
      await control.sendCheckCode(Number(enteredCode.trim()));
    } catch (err) {
      setPhase({ kind: 'error', messageKey: failureKey(reasonOf(err)) });
    }
  };

  const renderBody = () => {
    switch (phase.kind) {
      case 'starting':
      case 'finishing':
        return <Spinner />;
      case 'showQr':
        return (
          <>
            <QrCode data={phase.code} label={t('auth.qr.qrLabel')} />
            <ol className={css.steps}>
              <li>{t('auth.qr.signInStep1')}</li>
              <li>{t('auth.qr.signInStep2')}</li>
              <li>{t('auth.qr.linkStep3')}</li>
            </ol>
          </>
        );
      case 'enterCheckCode':
        return (
          <>
            <p className={css.text}>{t('auth.qr.enterCode')}</p>
            <Input
              className={css.codeInput}
              inputMode="numeric"
              maxLength={2}
              value={enteredCode}
              onChange={(e) => {
                setEnteredCode(e.target.value.replace(/\D/g, ''));
                setCodeError(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void sendCheckCode();
              }}
              error={codeError ? t('auth.qr.codeMismatch') : undefined}
              aria-label={t('auth.qr.enterCode')}
            />
            <Button size="lg" disabled={enteredCode.length !== 2} onClick={sendCheckCode}>
              {t('common.continue')}
            </Button>
          </>
        );
      case 'showCheckCode':
        return (
          <>
            <p className={css.text}>{t('auth.qr.showCode')}</p>
            <span className={css.checkCode}>{phase.checkCode}</span>
            <p className={css.text}>{t('auth.qr.waitingForApproval')}</p>
          </>
        );
      case 'waitingForApproval':
        return (
          <>
            {phase.checkCode && (
              <>
                <p className={css.text}>{t('auth.qr.showCode')}</p>
                <span className={css.checkCode}>{phase.checkCode}</span>
              </>
            )}
            {phase.userCode && (
              <>
                <p className={css.text}>{t('auth.qr.showApprovalCode')}</p>
                <span className={css.checkCode}>{phase.userCode}</span>
              </>
            )}
            <p className={css.text}>{t('auth.qr.waitingForApproval')}</p>
          </>
        );
      case 'error':
        return <p className={css.error}>{t(phase.messageKey)}</p>;
    }
  };

  return (
    <SetupStep title={t('auth.qr.signInTitle')} onBack={onBack}>
      <div className={css.body}>{renderBody()}</div>
    </SetupStep>
  );
}

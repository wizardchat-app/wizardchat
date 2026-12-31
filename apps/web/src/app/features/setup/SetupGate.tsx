import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useAtom, useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import type { WizardClient } from '@wizardchat/core';
import { readSetupStage, writeSetupStage, type SetupStage } from '@/core/setupStage';
import { isDesktop } from '@/bridge/desktop';
import { logout, onSessionInvalid } from '@/client/initMatrix';
import { AccountSwitchGuard } from '@/app/components/AccountSwitchGuard';
import { Spinner } from '@/app/components/Spinner';
import { ContextMenu } from '@/app/features/contextMenu/ContextMenu';
import { useSyncReady } from '@/app/hooks/useSync';
import { useSessionVerification } from '@/app/hooks/useSessionVerification';
import { sessionVerificationAtom, verifySkippedDeviceAtom } from '@/app/store/atoms';
import { formatUserId } from '@/util/matrix';
import { ConfirmDevice } from './ConfirmDevice';
import { RecoveryKeySetup } from './RecoveryKeySetup';
import { SettingsSetup } from './SettingsSetup';
import { SetupPage, SetupStep } from './SetupPage';
import * as css from './Setup.css';

/**
 * Shows the app once encryption and settings are set up on this device. After signing in the app waits behind
 * it; when an open app loses its encryption setup, the page covers it.
 */
export function SetupGate({ client, children }: { client: WizardClient; children: ReactNode }) {
  const { t } = useTranslation();
  const userId = client.userId() ?? '';
  const deviceId = client.session().deviceId;
  const [stage, setStage] = useState<SetupStage | null>(() => readSetupStage(userId));
  const [opened, setOpened] = useState(stage === null);
  const [makingKey, setMakingKey] = useState(false);
  const [replace, setReplace] = useState(false);
  const [skippedDevice, setSkippedDevice] = useAtom(verifySkippedDeviceAtom);
  const { status } = useAtomValue(sessionVerificationAtom);

  useSessionVerification(client, useSyncReady());
  useEffect(() => onSessionInvalid(() => void logout(userId)), [userId]);

  const finish = useCallback(() => {
    writeSetupStage(userId, null);
    setStage(null);
    setMakingKey(false);
    setReplace(false);
    setOpened(true);
  }, [userId]);

  const secured = useCallback(() => {
    if (opened) {
      finish();
      return;
    }
    writeSetupStage(userId, 'settings');
    setStage('settings');
    setMakingKey(false);
    setReplace(false);
  }, [opened, finish, userId]);

  const needsKey =
    makingKey || status === 'no-identity' || (stage === 'key' && status === 'verified');
  const needsConfirming = !needsKey && status === 'unverified' && skippedDevice !== deviceId;

  // Stays on the key while making it changes the status
  useEffect(() => {
    if (needsKey) setMakingKey(true);
  }, [needsKey]);

  // Confirming with an existing key makes the one that was being made obsolete. Only the user's choice
  // counts: right after a reload the new keys can look unconfirmed for a moment
  const keepExisting = useCallback(() => {
    if (stage !== 'key') return;
    writeSetupStage(userId, 'start');
    setStage('start');
  }, [stage, userId]);

  const done = stage === 'start' && !needsKey && status !== 'checking' && !needsConfirming;
  useEffect(() => {
    if (done) secured();
  }, [done, secured]);

  const visible = !opened || needsKey || needsConfirming;

  const choosingSettings =
    stage === 'settings' && !needsKey && !needsConfirming && status !== 'checking';

  const renderStep = () => {
    if (needsKey)
      return (
        <RecoveryKeySetup
          client={client}
          userId={userId}
          replace={replace}
          onReplace={() => setReplace(true)}
          onCancel={
            replace && status === 'unverified'
              ? () => {
                  writeSetupStage(userId, 'start');
                  setStage('start');
                  setMakingKey(false);
                  setReplace(false);
                }
              : undefined
          }
          onDone={secured}
        />
      );
    if (needsConfirming)
      return (
        <ConfirmDevice
          client={client}
          onKeepExisting={keepExisting}
          onStartOver={() => {
            setReplace(true);
            setMakingKey(true);
          }}
          onSkip={() => {
            setSkippedDevice(deviceId);
            secured();
          }}
        />
      );
    if (choosingSettings) return <SettingsSetup client={client} onDone={finish} />;
    return (
      <SetupStep title={t('setup.checkingTitle')}>
        <div className={css.waiting}>
          <Spinner size="sm" />
          {t('common.loading')}
        </div>
      </SetupStep>
    );
  };

  return (
    <>
      <AccountSwitchGuard client={client} />
      {opened && children}
      {visible && (
        <>
          {isDesktop && !opened && <ContextMenu />}
          <SetupPage
            step={choosingSettings ? 2 : 1}
            overApp={opened}
            pageEnd={
              <>
                <span className={css.signedInAs} title={userId}>
                  {formatUserId(userId)}
                </span>
                <button type="button" className={css.action} onClick={() => void logout()}>
                  {t('settings.account.logout')}
                </button>
              </>
            }
          >
            {renderStep()}
          </SetupPage>
        </>
      )}
    </>
  );
}

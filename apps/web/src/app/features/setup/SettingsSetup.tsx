import { useEffect, useState, type ReactNode } from 'react';
import { useSetAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import {
  CaretDownIcon,
  ChatCircleIcon,
  HouseIcon,
  SlidersHorizontalIcon,
} from '@phosphor-icons/react';
import type { WizardClient } from '@wizardchat/core';
import { Button } from '@/app/components/Button';
import { Spinner } from '@/app/components/Spinner';
import { ToggleRow } from '@/app/components/Toggle';
import { ChatListItem } from '@/app/pages/client/ChatListItem';
import * as listCss from '@/app/pages/client/RoomListPanel.css';
import * as spacesCss from '@/app/pages/client/SpacesList.css';
import { preferencesAtom, type Preferences } from '@/app/store/atoms';
import { fromCoreSettings } from '@/client/settingsSync';
import { getErrorMessage } from '@/util/error';
import { SetupStep } from './SetupPage';
import * as css from './Setup.css';

type Layout = 'default' | 'community';
type Look = Layout | 'keep';

const LAYOUTS: Record<Layout, Pick<Preferences, 'showRoomAvatars' | 'mergeHomeAndDms'>> = {
  default: { showRoomAvatars: true, mergeHomeAndDms: false },
  community: { showRoomAvatars: false, mergeHomeAndDms: true },
};

/** Web has no such setting, but the account's phones do */
const PHONE_NAVIGATION: Record<Layout, string> = { default: 'tabs', community: 'sidebar' };

const LAYOUT_LABELS: Record<Layout, string> = {
  default: 'setup.layoutDefault',
  community: 'setup.layoutCommunity',
};

const LAYOUT_NAMES: Layout[] = ['default', 'community'];

/** Asks whether this device syncs its settings, and how the app should look */
export function SettingsSetup({ client, onDone }: { client: WizardClient; onDone: () => void }) {
  const { t } = useTranslation();
  const setPreferences = useSetAtom(preferencesAtom);
  const [hasSettings, setHasSettings] = useState<boolean>();
  const [view, setView] = useState<'sync' | 'look'>('sync');
  const [sync, setSync] = useState(true);
  const [look, setLook] = useState<Look>('keep');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let left = false;
    void Promise.all([
      // Unknown counts as existing, so nobody's settings are replaced by accident
      client.syncedSettings().then(
        (settings) => Object.keys(fromCoreSettings(settings)).length > 0,
        () => true
      ),
      client.settingsSyncEnabled().catch(() => true),
    ]).then(([existing, enabled]) => {
      if (left) return;
      setSync(enabled);
      setLook(existing ? 'keep' : 'default');
      setHasSettings(existing);
    });
    return () => {
      left = true;
    };
  }, [client]);

  const save = async () => {
    setSaving(true);
    setError(undefined);
    try {
      await client.setSettingsSyncEnabled(sync);
      if (look !== 'keep') {
        const layout = LAYOUTS[look];
        await client.updateSyncedSettings({ ...layout, navigation: PHONE_NAVIGATION[look] });
        setPreferences((prev) => ({ ...prev, ...layout }));
      }
      onDone();
    } catch (err) {
      setError(getErrorMessage(err));
      setSaving(false);
    }
  };

  if (hasSettings === undefined)
    return (
      <SetupStep key="loading" title={t('setup.settingsTitle')}>
        <div className={css.waiting}>
          <Spinner size="sm" />
          {t('common.loading')}
        </div>
      </SetupStep>
    );

  if (view === 'sync')
    return (
      <SetupStep key="sync" title={t('setup.stepSettings')}>
        <div className={css.box}>
          <ToggleRow label={t('settings.privacy.syncSettings')} checked={sync} onChange={setSync} />
        </div>
        <Button size="lg" onClick={() => setView('look')}>
          {t('common.continue')}
        </Button>
      </SetupStep>
    );

  const choice = (value: Look, className: string, content: ReactNode) => (
    <label key={value} className={className}>
      <input
        type="radio"
        name="setup-look"
        className={css.lookInput}
        checked={look === value}
        disabled={saving}
        onChange={() => setLook(value)}
      />
      {content}
    </label>
  );

  return (
    <SetupStep
      key="look"
      title={t('setup.settingsTitle')}
      text={t('setup.settingsText')}
      onBack={saving ? undefined : () => setView('sync')}
    >
      <div className={css.looks} role="radiogroup" aria-label={t('setup.layout')}>
        {hasSettings ? (
          <>
            {choice(
              'keep',
              css.lookKeep,
              <>
                <SlidersHorizontalIcon size={28} className={css.optionIcon} />
                <span className={css.optionText}>
                  <span className={css.lookName}>{t('setup.keepSettings')}</span>
                  <span className={css.optionHint}>{t('setup.keepSettingsHint')}</span>
                </span>
              </>
            )}
            <div className={css.row}>
              <span>{t('setup.otherLayout')}</span>
              <span className={css.lookPills}>
                {LAYOUT_NAMES.map((name) => choice(name, css.lookPill, t(LAYOUT_LABELS[name])))}
              </span>
            </div>
            {look !== 'keep' && sync && (
              <p className={css.lookNote}>{t('setup.layoutOtherDevices')}</p>
            )}
          </>
        ) : (
          <div className={css.pair}>
            {LAYOUT_NAMES.map((name) =>
              choice(
                name,
                css.lookCard,
                <>
                  <LayoutPreview {...LAYOUTS[name]} />
                  <span className={css.lookName}>{t(LAYOUT_LABELS[name])}</span>
                </>
              )
            )}
          </div>
        )}
      </div>
      {error && (
        <p className={css.error} role="alert">
          {error}
        </p>
      )}
      <Button size="lg" loading={saving} onClick={() => void save()}>
        {t('common.continue')}
      </Button>
    </SetupStep>
  );
}

const PREVIEW_ROOMS = ['previewRoomTower', 'previewRoomClub'];
const noop = () => {};

/** The app's own room list, scaled down */
function LayoutPreview({ showRoomAvatars, mergeHomeAndDms }: (typeof LAYOUTS)[Layout]) {
  const { t } = useTranslation();
  const row = (key: string, isRoom: boolean) => (
    <ChatListItem
      key={key}
      name={t(`settings.appearance.${key}`)}
      roomId={key}
      isActive={false}
      showTypeBadge={isRoom}
      hideAvatar={isRoom && !showRoomAvatars}
      onClick={noop}
    />
  );
  const heading = (label: string) => (
    <div className={listCss.subspaceCategoryHeader}>
      <span className={listCss.subspaceToggle}>
        <span className={listCss.subspaceName}>{label}</span>
        <CaretDownIcon size={12} weight="bold" />
      </span>
    </div>
  );
  return (
    <div className={css.preview} inert>
      <div className={css.previewApp}>
        <div className={css.previewRail}>
          <span className={spacesCss.spaceBarBtnActive}>
            <span className={spacesCss.spacePill} />
            <HouseIcon size={20} weight="fill" />
          </span>
          {!mergeHomeAndDms && (
            <span className={spacesCss.spaceBarBtn}>
              <ChatCircleIcon size={20} />
            </span>
          )}
        </div>
        <div className={css.previewList}>
          <div className={listCss.roomHeader}>
            <span className={listCss.roomHeaderLabel}>{t('nav.home')}</span>
          </div>
          <div className={css.previewRows}>
            {mergeHomeAndDms && (
              <>
                {heading(t('room.dm.directMessages'))}
                {row('previewRoomMorgana', false)}
                {heading(t('nav.rooms'))}
              </>
            )}
            {PREVIEW_ROOMS.map((key) => row(key, true))}
          </div>
        </div>
      </div>
    </div>
  );
}

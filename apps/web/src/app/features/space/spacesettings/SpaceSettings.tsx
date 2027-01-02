import { useState, useLayoutEffect, useCallback, useRef } from 'react';
import { useAtom, useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import {
  SlidersIcon,
  UsersIcon,
  ShieldIcon,
  ScrollIcon,
  SmileyStickerIcon,
  VinylRecordIcon,
  XIcon,
  type Icon as PhosphorIcon,
} from '@phosphor-icons/react';
import {
  spaceSettingsRoomIdAtom,
  spaceSettingsHighlightAtom,
  emojiPickerAtom,
} from '@/app/store/atoms';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import {
  canViewAuditLog,
  useRoomDetails,
  useRoomSettings,
  useSpaceGraph,
  useUserId,
} from '@/app/data';
import { Dialog } from '@/app/components/Dialog/Dialog';
import { GeneralPanel } from './General';
import { PermissionsPanel } from '@/app/features/room/roomsettings/Permissions';
import { RoomPermissionsMatrix } from '@/app/features/room/roomsettings/RoomPermissionsMatrix';
import { EmojiStickerPanel } from '@/app/features/room/roomsettings/EmojiStickerPanel';
import { SoundsPanel } from '@/app/features/room/roomsettings/SoundsPanel';
import { AuditLogPanel } from '@/app/features/room/roomsettings/AuditLog';
import {
  SettingsSearchInput,
  SettingsSearchResults,
  useHighlightSetting,
  useSettingsSearch,
  type SettingsSearchResult,
} from '@/app/components/Settings/SettingsSearch';
import {
  SPACE_SETTINGS_INDEX,
  type SpaceSettingsTab,
} from '@/app/features/room/roomsettings/searchIndex';
import * as css from '@/app/components/Settings/Settings.css';

type Tab = SpaceSettingsTab;

const NAV: { tab: Tab; labelKey: string; Icon: PhosphorIcon }[] = [
  { tab: 'general', labelKey: 'room.settings.general.title', Icon: SlidersIcon },
  { tab: 'members', labelKey: 'common.members', Icon: UsersIcon },
  {
    tab: 'permissions',
    labelKey: 'room.settings.permissions.title',
    Icon: ShieldIcon,
  },
  { tab: 'audit', labelKey: 'room.settings.audit.title', Icon: ScrollIcon },
  {
    tab: 'emojis',
    labelKey: 'settings.emojisStickers.title',
    Icon: SmileyStickerIcon,
  },
  { tab: 'sounds', labelKey: 'call.soundboard.title', Icon: VinylRecordIcon },
];

export function SpaceSettings() {
  const emojiPickerOpen = !!useAtomValue(emojiPickerAtom);
  const { t } = useTranslation();
  const [spaceId, setSpaceId] = useAtom(spaceSettingsRoomIdAtom);
  const client = getMatrixClientOrNull();
  const [activeTab, setActiveTab] = useState<Tab>('general');
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState<string | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const clearHighlight = useCallback(() => setHighlight(null), []);
  useHighlightSetting(pageRef, highlight, clearHighlight);
  const userId = useUserId();
  const { data: settings } = useRoomSettings(spaceId);
  const canAudit = canViewAuditLog(settings, userId);
  const navItems = canAudit ? NAV : NAV.filter((item) => item.tab !== 'audit');
  const shownTab = !canAudit && activeTab === 'audit' ? 'general' : activeTab;
  const pages = navItems.map((item) => ({
    key: item.tab,
    label: t(item.labelKey),
    Icon: item.Icon,
  }));
  const results = useSettingsSearch(pages, SPACE_SETTINGS_INDEX, query);

  const graph = useSpaceGraph();
  const details = useRoomDetails(spaceId);
  const space = spaceId && graph.some((s) => s.spaceId === spaceId) ? (details ?? null) : null;

  const [pendingHighlight, setPendingHighlight] = useAtom(spaceSettingsHighlightAtom);

  useLayoutEffect(() => {
    if (spaceId) {
      setQuery('');
      setActiveTab('general');
    }
  }, [spaceId]);

  useLayoutEffect(() => {
    if (!spaceId || !pendingHighlight) return;
    setHighlight(pendingHighlight);
    setPendingHighlight(null);
  }, [spaceId, pendingHighlight, setPendingHighlight]);

  const close = useCallback(() => setSpaceId(null), [setSpaceId]);

  const valid = Boolean(spaceId && space);

  const openResult = (result: SettingsSearchResult<Tab>) => {
    setActiveTab(result.page);
    setHighlight(result.pageLabel ? result.label : null);
  };
  const search = (className: string) => (
    <SettingsSearchInput
      className={className}
      value={query}
      onChange={setQuery}
      onSubmit={() => results?.[0] && openResult(results[0])}
    />
  );
  const panel = (
    <div ref={pageRef}>
      {shownTab === 'general' && <GeneralPanel spaceId={spaceId!} onClose={close} />}
      {shownTab === 'members' && <PermissionsPanel roomId={spaceId!} />}
      {shownTab === 'permissions' && space && <RoomPermissionsMatrix roomId={spaceId!} />}
      {shownTab === 'audit' && space && client && (
        <AuditLogPanel roomId={spaceId!} client={client} />
      )}
      {shownTab === 'emojis' && space && client && (
        <EmojiStickerPanel roomId={spaceId!} client={client} />
      )}
      {shownTab === 'sounds' && space && client && (
        <SoundsPanel roomId={spaceId!} client={client} />
      )}
    </div>
  );

  return (
    <Dialog
      open={Boolean(spaceId)}
      trapPaused={emojiPickerOpen}
      onClose={close}
      size="xl"
      zIndex={7000}
      maxWidth="1080px"
      height="850px"
      surface="primary"
      bodyClassName={css.dialogBody}
      ariaLabel={t('common.settings')}
    >
      {valid && (
        <>
          <nav className={css.nav}>
            <span className={css.navLabel}>{t('common.settings')}</span>
            {search(css.navSearch)}
            {results ? (
              <SettingsSearchResults results={results} onSelect={openResult} />
            ) : (
              navItems.map((item) => {
                const isActive = shownTab === item.tab;
                return (
                  <button
                    key={item.tab}
                    type="button"
                    className={isActive ? css.navItemActive : css.navItem}
                    onClick={() => setActiveTab(item.tab)}
                  >
                    <item.Icon size={16} weight={isActive ? 'fill' : 'regular'} />
                    <span className={css.navLabelText}>{t(item.labelKey)}</span>
                  </button>
                );
              })
            )}
          </nav>

          <div className={css.content}>
            <button
              type="button"
              className={css.closeBtn}
              onClick={close}
              aria-label={t('common.close')}
            >
              <XIcon size={20} />
            </button>
            {panel}
          </div>
        </>
      )}
    </Dialog>
  );
}

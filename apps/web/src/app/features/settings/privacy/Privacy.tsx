import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAtom, useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import {
  typingIndicatorsAtom,
  sendReadReceiptsAtom,
  mediaVisibilityAtom,
  linkPreviewsAtom,
  stripPhotoMetadataAtom,
  compressImagesAtom,
  streamerModeAtom,
  streamerModeActiveAtom,
  type MediaVisibility,
  type LinkPreviews,
  type StreamerMode,
} from '@/app/store/atoms';
import { ToggleRow } from '@/app/components/Toggle';
import { Select } from '@/app/components/Select';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react';
import { Avatar } from '@/app/components/Avatar';
import { IconButton } from '@/app/components/Button';
import { useIgnoredUsers, useUnignoreUser } from '@/app/hooks/useIgnoredUsers';
import { flushSettings } from '@/app/hooks/useSettingsSync';
import { useInviteBlocking } from '@/app/hooks/useInviteBlocking';
import { useToast } from '@/app/hooks/useToast';
import { getErrorMessage } from '@/util/error';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import { useProfile } from '@/app/data';
import { formatUserId } from '@/util/matrix';
import { IS_WINDOWS_DESKTOP } from '@/app/util/platform';
import { RevealButton } from '@/app/components/Secret';
import { EmptyState } from '@/app/components/EmptyState';
import * as css from '../Settings.css';

const MEDIA_VISIBILITY_OPTIONS: Record<MediaVisibility, string> = {
  always: 'settings.privacy.mediaVisibilityAlways',
  private: 'settings.privacy.mediaVisibilityPrivate',
  never: 'settings.privacy.mediaVisibilityNever',
};

const LINK_PREVIEW_OPTIONS: Record<LinkPreviews, string> = {
  off: 'common.off',
  unencrypted: 'settings.privacy.linkPreviewsUnencrypted',
  all: 'settings.privacy.linkPreviewsAll',
};

const STREAMER_MODE_OPTIONS: Record<StreamerMode, string> = {
  always: 'settings.privacy.streamerModeAlways',
  screenshare: 'settings.privacy.streamerModeScreenshare',
  off: 'common.off',
};

export function Privacy() {
  const { t } = useTranslation();
  const [typingIndicators, setTypingIndicators] = useAtom(typingIndicatorsAtom);
  const [sendReadReceipts, setSendReadReceipts] = useAtom(sendReadReceiptsAtom);
  const [mediaVisibility, setMediaVisibility] = useAtom(mediaVisibilityAtom);
  const [linkPreviews, setLinkPreviews] = useAtom(linkPreviewsAtom);
  const [streamerMode, setStreamerMode] = useAtom(streamerModeAtom);
  const [stripPhotoMetadata, setStripPhotoMetadata] = useAtom(stripPhotoMetadataAtom);
  const [compressImages, setCompressImages] = useAtom(compressImagesAtom);

  return (
    <div>
      <h2 className={css.panelTitle}>{t('settings.privacy.title')}</h2>

      <div className={css.section}>
        <h3 className={css.sectionTitle}>{t('settings.privacy.chat')}</h3>

        <ToggleRow
          label={t('settings.privacy.typingIndicators')}
          description={t('settings.privacy.typingIndicatorsNote')}
          checked={typingIndicators}
          onChange={setTypingIndicators}
        />
        <ToggleRow
          label={t('settings.privacy.sendReadReceipts')}
          description={t('settings.privacy.readReceiptsNote')}
          checked={sendReadReceipts}
          onChange={setSendReadReceipts}
        />
        <div className={css.settingRow}>
          <div className={css.settingInfo}>
            <span className={css.settingLabel}>{t('settings.privacy.linkPreviews')}</span>
            <span className={css.settingNote}>{t('settings.privacy.linkPreviewsNote')}</span>
          </div>
          <Select
            aria-label={t('settings.privacy.linkPreviews')}
            value={linkPreviews}
            options={Object.entries(LINK_PREVIEW_OPTIONS).map(([option, labelKey]) => ({
              value: option,
              label: t(labelKey),
            }))}
            onChange={(v) => setLinkPreviews(v as LinkPreviews)}
          />
        </div>
      </div>

      <div className={css.divider} />

      <div className={css.section}>
        <h3 className={css.sectionTitle}>{t('settings.privacy.media')}</h3>

        <div className={css.settingRow}>
          <div className={css.settingInfo}>
            <span className={css.settingLabel}>{t('settings.privacy.mediaVisibility')}</span>
          </div>
          <Select
            aria-label={t('settings.privacy.mediaVisibility')}
            value={mediaVisibility}
            options={Object.entries(MEDIA_VISIBILITY_OPTIONS).map(([option, labelKey]) => ({
              value: option,
              label: t(labelKey),
            }))}
            onChange={(v) => setMediaVisibility(v as MediaVisibility)}
          />
        </div>
        <ToggleRow
          label={t('settings.privacy.stripPhotoMetadata')}
          description={t('settings.privacy.stripPhotoMetadataNote')}
          checked={stripPhotoMetadata}
          onChange={setStripPhotoMetadata}
        />
        <ToggleRow
          label={t('settings.privacy.compressImages')}
          description={t('settings.privacy.compressImagesNote')}
          checked={compressImages}
          onChange={setCompressImages}
        />
      </div>

      <div className={css.divider} />

      <div className={css.section}>
        <h3 className={css.sectionTitle}>{t('settings.privacy.other')}</h3>

        <div className={css.settingRow}>
          <div className={css.settingInfo}>
            <span className={css.settingLabel}>{t('settings.privacy.streamerMode')}</span>
            <span className={css.settingNote}>{t('settings.privacy.streamerModeNote')}</span>
          </div>
          <Select
            aria-label={t('settings.privacy.streamerMode')}
            value={streamerMode}
            options={Object.entries(STREAMER_MODE_OPTIONS).map(([option, labelKey]) => ({
              value: option,
              label: t(labelKey),
            }))}
            onChange={(v) => setStreamerMode(v as StreamerMode)}
          />
        </div>

        {IS_WINDOWS_DESKTOP && <BlockCaptureToggle />}
        <BlockInvitesToggle />
        <SyncSettingsToggle />
      </div>

      <div className={css.divider} />

      <IgnoredUsers />
    </div>
  );
}

function BlockCaptureToggle() {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const queryKey = ['desktop-window-settings'];
  const { data: settings } = useQuery({
    queryKey,
    queryFn: () => window.desktopAPI!.getWindowSettings!(),
    staleTime: 0,
  });

  if (!settings) return null;

  return (
    <ToggleRow
      label={t('settings.privacy.blockCapture')}
      description={t('settings.privacy.blockCaptureNote')}
      checked={settings.blockCapture}
      onChange={async (next) => {
        queryClient.setQueryData(queryKey, { ...settings, blockCapture: next });
        try {
          await window.desktopAPI!.setWindowSettings!({ blockCapture: next });
        } catch (err) {
          toast.error(t('common.error', { error: getErrorMessage(err) }));
          void queryClient.invalidateQueries({ queryKey });
        }
      }}
    />
  );
}

function BlockInvitesToggle() {
  const { t } = useTranslation();
  const toast = useToast();
  const { supported, blocked, setBlocked } = useInviteBlocking(getMatrixClientOrNull());
  const [pending, setPending] = useState<boolean | null>(null);

  if (!supported) return null;

  return (
    <ToggleRow
      label={t('settings.privacy.blockInvites')}
      description={t('settings.privacy.blockInvitesNote')}
      checked={pending ?? blocked}
      onChange={async (next) => {
        setPending(next);
        try {
          await setBlocked(next);
        } catch (err) {
          toast.error(t('common.error', { error: getErrorMessage(err) }));
        } finally {
          setPending(null);
        }
      }}
    />
  );
}

function SyncSettingsToggle() {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const client = getMatrixClientOrNull();
  const queryKey = ['settings-sync-enabled', client?.userId()];
  const { data: enabled } = useQuery({
    queryKey,
    queryFn: () => client!.settingsSyncEnabled(),
    enabled: !!client,
    staleTime: 0,
  });

  if (!client || enabled === undefined) return null;

  return (
    <ToggleRow
      label={t('settings.privacy.syncSettings')}
      description={t('settings.privacy.syncSettingsNote')}
      checked={enabled}
      onChange={async (next) => {
        queryClient.setQueryData(queryKey, next);
        try {
          await flushSettings();
          await client.setSettingsSyncEnabled(next);
        } catch (err) {
          queryClient.setQueryData(queryKey, !next);
          toast.error(t('common.error', { error: getErrorMessage(err) }));
        }
      }}
    />
  );
}

function IgnoredUsers() {
  const { t } = useTranslation();
  const ignored = useIgnoredUsers();
  const unignore = useUnignoreUser();
  const streamer = useAtomValue(streamerModeActiveAtom);
  const [revealed, setRevealed] = useState(false);

  return (
    <div className={css.section}>
      <h3 className={css.sectionTitle}>{t('settings.privacy.ignoredUsers')}</h3>
      {ignored.length === 0 ? (
        <EmptyState>{t('settings.privacy.noIgnoredUsers')}</EmptyState>
      ) : streamer && !revealed ? (
        <div className={css.settingRow}>
          <span className={css.settingNote}>
            {t('settings.privacy.ignoredUsersHidden', { count: ignored.length })}
          </span>
          <RevealButton shown={false} onToggle={() => setRevealed(true)} />
        </div>
      ) : (
        ignored.map((userId) => (
          <IgnoredUserRow key={userId} userId={userId} onUnignore={unignore} />
        ))
      )}
    </div>
  );
}

function IgnoredUserRow({
  userId,
  onUnignore,
}: {
  userId: string;
  onUnignore: (userId: string, displayName: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const client = getMatrixClientOrNull();
  const { data: user } = useProfile(userId);
  const name = user?.displayName || formatUserId(userId);
  return (
    <div className={css.permRow}>
      <Avatar
        name={name}
        id={userId}
        mxcUrl={user?.avatarUrl}
        client={client ?? undefined}
        size="sm"
        placeholder="logo"
      />
      <div className={css.permRowName}>
        <div>{name}</div>
        <div className={css.permRowId}>{userId}</div>
      </div>
      <IconButton
        size="xs"
        tooltip={t('profile.unignoreUser')}
        aria-label={t('profile.unignoreUser')}
        onClick={() => void onUnignore(userId, name)}
      >
        <ArrowCounterClockwiseIcon size={16} />
      </IconButton>
    </div>
  );
}

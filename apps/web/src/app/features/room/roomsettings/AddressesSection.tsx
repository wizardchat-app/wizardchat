import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { TrashIcon } from '@phosphor-icons/react';
import { refreshRoomSettings, useClient, useRoomSettings } from '@/app/data';
import { Button, IconButton } from '@/app/components/Button';
import { Input } from '@/app/components/Input';
import { Toggle } from '@/app/components/Toggle';
import { useToast } from '@/app/hooks/useToast';
import { useCanSendState } from '@/app/hooks/useCanSendState';
import { getErrorMessage } from '@/util/error';
import * as css from '@/app/components/Settings/Settings.css';
import { vars } from '@/theme/vars.css';

const ALIAS_PATTERN = /^#[A-Za-z0-9.\-_/=]+:[A-Za-z0-9.\-_]+$/;

const rowStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '10px 12px',
  borderRadius: 8,
  backgroundColor: vars.color.bgSecondary,
  marginBottom: 6,
} as const;

const aliasStyle = {
  flex: 1,
  fontSize: '0.9rem',
  fontFamily: 'monospace',
  color: vars.color.textPrimary,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
} as const;

export function AddressesSection({ roomId }: { roomId: string }) {
  const { t } = useTranslation();
  const client = useClient();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: settings } = useRoomSettings(roomId);
  const can = useCanSendState(roomId);
  const canEdit = can('m.room.canonical_alias');
  const [newAlias, setNewAlias] = useState('');
  const [adding, setAdding] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const published = settings?.published ?? false;
  const canPublish = published || settings?.joinRule === 'public';
  const canonicalAlias = settings?.canonicalAlias || null;
  const otherAliases = [
    ...new Set([...(settings?.altAliases ?? []), ...(settings?.localAliases ?? [])]),
  ].filter((a) => a !== canonicalAlias);
  const refresh = () => refreshRoomSettings(queryClient, roomId);

  const run = async (work: () => Promise<void>) => {
    try {
      await work();
      void refresh();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const handleAdd = async () => {
    const alias = newAlias.trim();
    if (!ALIAS_PATTERN.test(alias)) return;
    setAdding(true);
    try {
      await client.addAddress(roomId, alias);
      setNewAlias('');
      void refresh();
    } catch (err) {
      toast.error(
        getErrorMessage(err).includes('already in use')
          ? t('room.settings.addresses.aliasInUse')
          : t('room.settings.addresses.invalidFormat')
      );
    } finally {
      setAdding(false);
    }
  };

  const handlePublish = async (value: boolean) => {
    setPublishing(true);
    try {
      await client.setPublished(roomId, value);
      void refresh();
    } catch (err) {
      toast.error(
        /not (allowed|permitted) to publish/i.test(getErrorMessage(err))
          ? t('room.settings.addresses.publishRefused')
          : getErrorMessage(err)
      );
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className={css.section}>
      <h3 className={css.sectionTitle}>{t('room.settings.addresses.title')}</h3>

      <div className={css.settingRow}>
        <div className={css.settingInfo}>
          <span className={css.settingLabel}>{t('room.settings.addresses.publish')}</span>
          <span className={css.settingNote}>
            {canPublish
              ? t('room.settings.addresses.publishNote')
              : t('room.settings.addresses.publishNeedsPublic')}
          </span>
        </div>
        <Toggle
          checked={published}
          disabled={!canEdit || !canPublish || publishing || !settings}
          onChange={(checked) => void handlePublish(checked)}
          ariaLabel={t('room.settings.addresses.publish')}
        />
      </div>

      {canonicalAlias ? (
        <div style={rowStyle}>
          <span style={aliasStyle}>{canonicalAlias}</span>
          <span
            style={{
              fontSize: '0.72rem',
              fontWeight: 600,
              padding: '2px 8px',
              borderRadius: 10,
              backgroundColor: vars.color.accent,
              color: vars.color.onAccent,
              flexShrink: 0,
            }}
          >
            {t('room.settings.addresses.mainAddress')}
          </span>
          <IconButton
            size="sm"
            onClick={() => void run(() => client.removeAddress(roomId, canonicalAlias))}
            aria-label={t('common.remove')}
            disabled={!canEdit}
          >
            <TrashIcon size={16} />
          </IconButton>
        </div>
      ) : (
        <p className={css.settingNote}>{t('room.settings.addresses.noAddresses')}</p>
      )}

      {otherAliases.map((alias) => (
        <div key={alias} style={rowStyle}>
          <span style={aliasStyle}>{alias}</span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void run(() => client.setMainAddress(roomId, alias))}
            disabled={!canEdit}
          >
            {t('room.settings.addresses.mainAddress')}
          </Button>
          <IconButton
            size="sm"
            onClick={() => void run(() => client.removeAddress(roomId, alias))}
            aria-label={t('common.remove')}
            disabled={!canEdit}
          >
            <TrashIcon size={16} />
          </IconButton>
        </div>
      ))}

      <div className={css.flexRowWrap} style={{ marginTop: 16 }}>
        <div className={css.flexOne}>
          <Input
            placeholder={t('room.settings.addresses.addressPlaceholder')}
            value={newAlias}
            onChange={(e) => setNewAlias(e.target.value)}
            disabled={!canEdit}
          />
        </div>
        <Button
          variant="primary"
          loading={adding}
          onClick={handleAdd}
          disabled={!canEdit || !ALIAS_PATTERN.test(newAlias.trim())}
        >
          {t('room.settings.addresses.addAddress')}
        </Button>
      </div>
    </div>
  );
}

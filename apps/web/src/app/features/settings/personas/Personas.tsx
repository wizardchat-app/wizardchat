import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAtomValue } from 'jotai';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import type { SavedPersona } from '@wizardchat/core';
import { useClient } from '@/app/data';
import { userColor } from '@/app/features/room/roles';
import { appliedThemeColorsAtom } from '@/theme/appliedColors';
import { useToast } from '@/app/hooks/useToast';
import { useConfirm } from '@/app/hooks/useConfirm';
import { getErrorMessage } from '@/util/error';
import { Button, IconButton } from '@/app/components/Button';
import { Select } from '@/app/components/Select';
import { Avatar } from '@/app/components/Avatar';
import * as panelCss from '@/app/components/Settings/Settings.css';
import * as css from '../emojis/EmojisStickers.css';
import { PersonaEditor } from './PersonaEditor';
import { usePersonas } from './usePersonas';
import { TriggerTag } from './TriggerTag';
import { triggerTags } from './Personas.css';

const NONE = '';

export function Personas() {
  const { t } = useTranslation();
  const client = useClient();
  const theme = useAtomValue(appliedThemeColorsAtom);
  const toast = useToast();
  const confirm = useConfirm();
  const catalog = usePersonas(client);
  const [editing, setEditing] = useState<SavedPersona | 'new' | null>(null);
  const personas = catalog?.personas ?? [];

  const run = (task: () => Promise<unknown>) =>
    task().catch((err: unknown) => toast.error(t('common.error', { error: getErrorMessage(err) })));

  const remove = async (persona: SavedPersona) => {
    const ok = await confirm({
      title: t('settings.personas.deleteTitle'),
      message: t('settings.personas.deleteMessage', { name: persona.displayName ?? persona.id }),
      danger: true,
      confirmLabel: t('common.delete'),
    });
    if (ok) void run(() => client.deletePersona(persona.id));
  };

  return (
    <div>
      <h2 className={panelCss.panelTitle}>{t('settings.personas.title')}</h2>
      <div className={panelCss.section}>
        <p className={panelCss.settingNote} style={{ marginBottom: 16 }}>
          {t('settings.personas.note')}
        </p>
        <div className={css.headerRow}>
          <h3 className={panelCss.sectionTitle}>{t('settings.personas.yours')}</h3>
          <Button variant="secondary" size="sm" onClick={() => setEditing('new')}>
            <PlusIcon size={16} className={panelCss.iconBefore} />
            {t('settings.personas.new')}
          </Button>
        </div>
        {personas.length === 0 ? (
          <div className={css.emptyPacks}>{t('settings.personas.empty')}</div>
        ) : (
          <div className={css.packList}>
            {personas.map((persona, index) => (
              <div key={persona.id} className={css.packCard}>
                <Avatar
                  name={persona.displayName ?? '?'}
                  id={persona.id}
                  mxcUrl={persona.avatarUrl}
                  client={client}
                  size="sm"
                  placeholder="logo"
                />
                <div className={css.packCardInfo}>
                  <span
                    className={css.packCardName}
                    style={{ color: userColor(persona.id, theme) }}
                  >
                    {persona.displayName ?? persona.id}
                  </span>
                  {persona.triggers.length > 0 && (
                    <span className={triggerTags}>
                      {persona.triggers.map((trigger, i) => (
                        <TriggerTag key={i} trigger={trigger} />
                      ))}
                    </span>
                  )}
                </div>
                <div className={css.packCardActions}>
                  <IconButton
                    aria-label={t('common.moveUp')}
                    tooltip={t('common.moveUp')}
                    disabled={index === 0}
                    onClick={() => void run(() => client.movePersona(persona.id, index - 1))}
                  >
                    <ArrowUpIcon size={16} />
                  </IconButton>
                  <IconButton
                    aria-label={t('common.moveDown')}
                    tooltip={t('common.moveDown')}
                    disabled={index === personas.length - 1}
                    onClick={() => void run(() => client.movePersona(persona.id, index + 1))}
                  >
                    <ArrowDownIcon size={16} />
                  </IconButton>
                  <IconButton
                    aria-label={t('common.edit')}
                    tooltip={t('common.edit')}
                    onClick={() => setEditing(persona)}
                  >
                    <PencilSimpleIcon size={16} />
                  </IconButton>
                  <IconButton
                    danger
                    aria-label={t('common.remove')}
                    tooltip={t('common.remove')}
                    onClick={() => void remove(persona)}
                  >
                    <TrashIcon size={16} />
                  </IconButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className={panelCss.divider} />
      <div className={panelCss.section}>
        <div className={panelCss.settingRow}>
          <div className={panelCss.settingInfo}>
            <span className={panelCss.settingLabel}>{t('settings.personas.default')}</span>
            <span className={panelCss.settingNote}>{t('settings.personas.defaultNote')}</span>
          </div>
          <Select
            value={catalog?.defaultId ?? NONE}
            aria-label={t('settings.personas.default')}
            onChange={(id) => void run(() => client.setDefaultPersona(id || null))}
            options={[
              { value: NONE, label: t('composer.persona.yourself') },
              ...personas.map((p) => ({ value: p.id, label: p.displayName ?? p.id })),
            ]}
          />
        </div>
      </div>
      {editing && (
        <PersonaEditor
          persona={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

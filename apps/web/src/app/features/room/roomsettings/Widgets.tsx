import { useState, useCallback } from 'react';
import type { WizardClient } from '@wizardchat/core';
import { useTranslation } from 'react-i18next';
import { BracketsCurlyIcon, PencilSimpleIcon, TrashIcon, PlusIcon } from '@phosphor-icons/react';
import { Button, IconButton } from '@/app/components/Button';
import { useWidgets } from '@/app/hooks/useWidgets';
import type { RoomWidget } from '@/app/hooks/useWidgets';
import { useToast } from '@/app/hooks/useToast';
import { useCanSendState } from '@/app/hooks/useCanSendState';
import { getErrorMessage } from '@/util/error';
import { useConfirm } from '@/app/hooks/useConfirm';
import { AddWidgetModal } from '@/app/features/widget/AddWidgetModal';
import { EditWidgetModal } from '@/app/features/widget/EditWidgetModal';
import { widgetHost, widgetIcon } from '@/app/features/widget/widgetKinds';
import { WidgetEditorModal } from '../WidgetEditorModal';
import * as css from './RoomSettingsEmojiSticker.css';
import * as editorCss from '@/app/features/soundboard/SoundPackEditor.css';
import * as panelCss from '@/app/components/Settings/Settings.css';

interface Props {
  roomId: string;
  client: WizardClient;
}

export function Widgets({ roomId, client }: Props) {
  const { t } = useTranslation();
  const toast = useToast();
  const confirmDialog = useConfirm();
  const { widgets, loaded, removeWidget, addWidget, editWidget } = useWidgets(client, roomId);
  const canManage = useCanSendState(roomId)('im.vector.modular.widgets');

  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<RoomWidget | null>(null);
  const [editingJson, setEditingJson] = useState<RoomWidget | null>(null);
  const [savingJson, setSavingJson] = useState(false);

  const saveJson = useCallback(
    async (stateKey: string, content: Record<string, unknown>) => {
      setSavingJson(true);
      try {
        await client.setStateEvent(roomId, 'im.vector.modular.widgets', stateKey, content);
        setEditingJson(null);
      } catch (err) {
        toast.error(t('room.settings.widgets.widgetSaveFailed', { error: getErrorMessage(err) }));
      } finally {
        setSavingJson(false);
      }
    },
    [client, roomId, toast, t]
  );

  const remove = useCallback(
    async (widget: RoomWidget) => {
      const ok = await confirmDialog({
        title: t('room.settings.widgets.removeWidgetTitle'),
        message: t('room.settings.widgets.removeWidgetConfirm', {
          name: widget.name || widgetHost(widget),
        }),
        danger: true,
      });
      if (!ok) return;
      try {
        await removeWidget(widget.stateKey);
      } catch (err) {
        toast.error(t('room.settings.widgets.widgetRemoveFailed', { error: getErrorMessage(err) }));
      }
    },
    [confirmDialog, removeWidget, toast, t]
  );

  return (
    <div>
      <h2 className={panelCss.panelTitle}>{t('room.settings.widgets.title')}</h2>
      <p className={panelCss.settingNote} style={{ marginBottom: 16 }}>
        {t('room.settings.widgets.description')}
      </p>

      <Button variant="primary" onClick={() => setAdding(true)} disabled={!canManage}>
        <PlusIcon size={16} className={panelCss.iconBefore} />
        {t('room.settings.widgets.addWidgetBtn')}
      </Button>

      <div className={panelCss.divider} />

      {!loaded ? (
        <div className={css.packList}>
          {[0, 1].map((i) => (
            <div key={i} className={editorCss.skeleton} style={{ height: 58 }} />
          ))}
        </div>
      ) : widgets.length === 0 ? (
        <div className={css.emptyPacks}>{t('room.settings.widgets.noWidgets')}</div>
      ) : (
        <div className={css.packList}>
          {widgets.map((widget) => (
            <div key={widget.stateKey} className={css.packCard}>
              <div className={css.packCardPreview}>{widgetIcon(widget, 20)}</div>
              <div className={css.packCardInfo}>
                <span className={css.packCardName}>
                  {widget.name || t('room.settings.widgets.untitled')}
                </span>
                <span className={css.packCardMeta}>{widgetHost(widget)}</span>
              </div>
              <div className={css.packCardActions}>
                <IconButton
                  size="sm"
                  onClick={() => setEditing(widget)}
                  aria-label={t('common.edit')}
                  tooltip={t('common.edit')}
                  disabled={!canManage}
                >
                  <PencilSimpleIcon size={16} />
                </IconButton>
                <IconButton
                  size="sm"
                  onClick={() => setEditingJson(widget)}
                  aria-label={t('room.widgets.editJson')}
                  tooltip={t('room.widgets.editJson')}
                  disabled={!canManage}
                >
                  <BracketsCurlyIcon size={16} />
                </IconButton>
                <IconButton
                  size="sm"
                  onClick={() => void remove(widget)}
                  aria-label={t('room.settings.widgets.removeWidget')}
                  tooltip={t('room.settings.widgets.removeWidget')}
                  disabled={!canManage}
                >
                  <TrashIcon size={16} className={css.dangerIcon} />
                </IconButton>
              </div>
            </div>
          ))}
        </div>
      )}

      <AddWidgetModal
        open={adding}
        client={client}
        roomId={roomId}
        onClose={() => setAdding(false)}
        onAdd={addWidget}
      />
      <EditWidgetModal widget={editing} onClose={() => setEditing(null)} onSave={editWidget} />
      <WidgetEditorModal
        open={editingJson !== null}
        widget={editingJson}
        client={client}
        saving={savingJson}
        onClose={() => setEditingJson(null)}
        onSave={saveJson}
      />
    </div>
  );
}

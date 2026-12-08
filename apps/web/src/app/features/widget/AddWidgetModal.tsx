import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { WidgetTemplate, WizardClient } from '@wizardchat/core';
import { BracketsCurlyIcon, PlusIcon } from '@phosphor-icons/react';
import { CaretRightIcon } from '@/app/components/icons/directional';
import { Modal } from '@/app/components/Modal';
import { Button } from '@/app/components/Button';
import { Input } from '@/app/components/Input';
import { errorCode } from '@/core/client';
import { useToast } from '@/app/hooks/useToast';
import { getErrorMessage } from '@/util/error';
import { WidgetEditorModal } from '@/app/features/room/WidgetEditorModal';
import { templateIcon } from './widgetKinds';
import * as css from './AddWidgetModal.css';

interface Props {
  open: boolean;
  client: WizardClient;
  roomId: string;
  onClose: () => void;
  onAdd: (template: string, name: string, link: string | null) => Promise<void>;
}

export function AddWidgetModal({ open, client, roomId, onClose, onAdd }: Props) {
  const { t } = useTranslation();
  const toast = useToast();
  const [templates, setTemplates] = useState<WidgetTemplate[]>([]);
  const [picked, setPicked] = useState<WidgetTemplate | null>(null);
  const [name, setName] = useState('');
  const [link, setLink] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [json, setJson] = useState(false);
  const [savingJson, setSavingJson] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPicked(null);
    setJson(false);
    setError(null);
    client
      .widgetTemplates()
      .then(setTemplates)
      .catch(() => setTemplates([]));
  }, [open, client]);

  const pick = (template: WidgetTemplate) => {
    setPicked(template);
    setName(t(`room.widgets.templates.${template.id}.name`));
    setLink('');
    setError(null);
  };

  const curated = templates.filter((template) => template.id !== 'custom');
  const custom = templates.find((template) => template.id === 'custom');

  const canAdd = !!picked && name.trim() !== '' && (!picked.needsLink || link.trim() !== '');

  const add = async () => {
    if (!picked || !canAdd) return;
    setSaving(true);
    setError(null);
    try {
      await onAdd(picked.id, name.trim(), picked.needsLink ? link.trim() : null);
      onClose();
    } catch (err) {
      setError(
        errorCode(err) === 'invalidWidgetLink'
          ? t('room.widgets.invalidLink', {
              name: t(`room.widgets.templates.${picked.id}.name`),
            })
          : t('room.settings.widgets.widgetSaveFailed', { error: getErrorMessage(err) })
      );
    } finally {
      setSaving(false);
    }
  };

  const saveJson = async (stateKey: string, content: Record<string, unknown>) => {
    setSavingJson(true);
    try {
      await client.setStateEvent(roomId, 'im.vector.modular.widgets', stateKey, content);
      onClose();
    } catch (err) {
      toast.error(t('room.settings.widgets.widgetSaveFailed', { error: getErrorMessage(err) }));
    } finally {
      setSavingJson(false);
    }
  };

  if (json) {
    return (
      <WidgetEditorModal
        open={open}
        widget={null}
        client={client}
        saving={savingJson}
        onClose={onClose}
        onSave={saveJson}
      />
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={picked ? t(`room.widgets.templates.${picked.id}.name`) : t('room.widgets.addTitle')}
      footer={
        picked ? (
          <>
            <Button variant="secondary" onClick={() => setPicked(null)} disabled={saving}>
              {t('common.back')}
            </Button>
            <Button variant="primary" loading={saving} disabled={!canAdd} onClick={add}>
              {t('room.settings.widgets.addWidgetBtn')}
            </Button>
          </>
        ) : undefined
      }
    >
      {picked ? (
        <form
          className={css.form}
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <p className={css.intro}>{t(`room.widgets.templates.${picked.id}.description`)}</p>
          {picked.needsLink && (
            <Input
              data-dialog-autofocus
              label={t(`room.widgets.templates.${picked.id}.link`)}
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder={t(`room.widgets.templates.${picked.id}.placeholder`)}
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              error={error ?? undefined}
            />
          )}
          <Input
            data-dialog-autofocus={picked.needsLink ? undefined : true}
            label={t('common.name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {!picked.needsLink && error && <p className={css.error}>{error}</p>}
          <button type="submit" hidden />
        </form>
      ) : (
        <>
          <div className={css.grid}>
            {curated.map((template) => (
              <button
                key={template.id}
                type="button"
                className={css.card}
                onClick={() => pick(template)}
              >
                <span className={css.cardIcon}>{templateIcon(template.id, 20)}</span>
                <span className={css.cardText}>
                  <span className={css.cardName}>
                    {t(`room.widgets.templates.${template.id}.name`)}
                  </span>
                  <span className={css.cardDescription}>
                    {t(`room.widgets.templates.${template.id}.description`)}
                  </span>
                </span>
                <CaretRightIcon size={16} className={css.cardCaret} />
              </button>
            ))}
          </div>
          <div className={css.or}>{t('room.widgets.or')}</div>
          <div className={css.customList}>
            {custom && (
              <button type="button" className={css.customCard} onClick={() => pick(custom)}>
                <PlusIcon size={16} />
                <span className={css.cardText}>
                  <span className={css.cardName}>{t('room.widgets.templates.custom.name')}</span>
                  <span className={css.cardDescription}>
                    {t('room.widgets.templates.custom.description')}
                  </span>
                </span>
              </button>
            )}
            <button type="button" className={css.customCard} onClick={() => setJson(true)}>
              <BracketsCurlyIcon size={16} />
              <span className={css.cardText}>
                <span className={css.cardName}>{t('room.widgets.addJson')}</span>
                <span className={css.cardDescription}>{t('room.widgets.addJsonDescription')}</span>
              </span>
            </button>
          </div>
          <p className={css.privacy}>{t('room.settings.widgets.privacy')}</p>
        </>
      )}
    </Modal>
  );
}
